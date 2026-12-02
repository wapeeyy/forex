"""Behaviour of the EA hook + bridge ack wait (reference model of the MQL5 code, see apex_agent/hook_model.py)."""
from apex_agent.hook_model import PAUSED, RUNNING, STOPPED, Bridge, Hook, Terminal


def setup():
    t = Terminal()
    h, b = Hook(t), Bridge(t)
    h.init(); b.heartbeat_ok()
    return t, h, b


def test_running_with_fresh_bridge_allows_entries():
    _, h, _ = setup()
    assert h.entries_allowed() == (True, "")


def test_pause_blocks_entries_immediately_and_is_confirmed_only_after_ea_ack():
    t, h, b = setup()
    b.command("c1", 1, PAUSED, t.now + 60)
    ok, why = h.entries_allowed()                      # same instant the bridge wrote the request
    assert not ok and "PAUSED" in why
    b.check_acks()
    assert b.acks == []                                # EA applied but has not acked yet → not confirmed
    t.now += 1; h.tick(); b.check_acks()
    assert b.acks == [("c1", "CONFIRMED", "ea_ack=1;mode=2;entries=off")]


def test_stop_request_blocks_even_before_the_ea_applied_it():
    t, h, b = setup()
    b.command("c1", 1, STOPPED, t.now + 60)
    assert t.gv["ENTRIES"] == 0                        # bridge-side fail-safe
    h.mode = RUNNING
    assert h.entries_allowed()[0] is False


def test_safe_stop_ack_waits_until_own_pending_orders_are_gone():
    t, h, b = setup()
    t.own_pending_orders = 2
    b.command("c1", 1, STOPPED, t.now + 120)
    h.tick(); t.now += 1; h.tick(); b.check_acks()
    assert b.acks == [] and h.entries_allowed()[1].startswith("APEX: SAFE_STOP")
    t.own_pending_orders = 0                           # EA cancelled them
    t.now += 1; h.tick(); b.check_acks()
    assert b.acks[0][:2] == ("c1", "CONFIRMED")


def test_resume_allows_again():
    t, h, b = setup()
    b.command("c1", 1, PAUSED, t.now + 60); h.tick(); t.now += 1; h.tick(); b.check_acks()
    b.command("c2", 2, RUNNING, t.now + 60); h.tick(); t.now += 1; h.tick(); b.heartbeat_ok(); b.check_acks()
    assert h.entries_allowed() == (True, "")
    assert [a[1] for a in b.acks] == ["CONFIRMED", "CONFIRMED"]


def test_fail_safe_stale_or_missing_bridge_blocks_entries():
    t, h, b = setup()
    t.now += 31
    ok, why = h.entries_allowed()
    assert not ok and "tiada sambungan APEX" in why
    b.heartbeat_ok()
    assert h.entries_allowed()[0]
    del t.gv["BRIDGE_TS"]
    assert "tidak dijumpai" in h.entries_allowed()[1]


def test_no_hook_means_failed_ea_no_ack_never_confirmed():
    t, _, b = setup()                                  # hook never ticks (EA without hook / EA stopped)
    b.command("c1", 1, PAUSED, t.now + 60)
    t.now += 31; b.check_acks()
    assert b.acks == [("c1", "FAILED", "ea_no_ack")]


def test_newer_command_supersedes_older_waiting_one():
    t, h, b = setup()
    b.command("c1", 1, PAUSED, t.now + 60)
    b.command("c2", 2, STOPPED, t.now + 60)
    h.tick(); t.now += 1; h.tick(); b.check_acks()
    assert ("c1", "FAILED", "superseded") in b.acks and b.acks[-1][:2] == ("c2", "CONFIRMED")


def test_control_off_or_tester_does_not_gate():
    t = Terminal()
    assert Hook(t, control=False).entries_allowed()[0] and Hook(t, tester=True).entries_allowed()[0]
