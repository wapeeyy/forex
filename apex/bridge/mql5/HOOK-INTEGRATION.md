# Strategy-EA hook — PROPOSAL, NOT APPLIED

**Status: waiting for owner approval. `ea/WallStreet_SuperScalp_v1.6.mq5` has not been changed.**

Without this hook, APEX commands only set flags inside the terminal; the strategy EA does not read them, and APEX keeps
the EA state as **UNKNOWN** (the UI says "hook: not installed").

## Proposed change (3 lines, entry gate only)
```mql5
#include "ApexEaHook.mqh"                 // 1. top of the file, after other includes

void OnTimer() { ApexHookBeat(); ... }    // 2. first line of the existing OnTimer()

// 3. at the start of the function that opens a NEW layer/basket (e.g. OpenScalpLayer), before any order:
if(!ApexEntriesAllowed(lot)) { blockReason = "APEX: entries paused"; return false; }
```

## What it does NOT change
Stop loss, take profit, trailing, basket management, recovery, schedule, daily/weekly limits, CLOSE logic — untouched.
If the bridge/cloud is offline the flag simply keeps its last value (default: entries allowed), and the EA's own
protections continue. PAUSE/SAFE_STOP therefore = "no new entries, protective management stays active".

## Test plan before enabling (demo account only)
1. Compile the modified EA; confirm the Strategy Tester results are identical with the flag never set.
2. On demo: PAUSE → no new baskets open; existing basket still trails and closes normally.
3. RESUME → entries resume. 4. Kill the bridge → EA keeps last mode; protections still active.
