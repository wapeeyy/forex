import { render, screen } from "@testing-library/react";
import { faqs } from "@/lib/faq";
import { buildStatus } from "@/lib/site";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: () => {} }) }));
vi.mock("@/lib/actions/auth", () => ({
  signUpAction: async () => ({}), signInAction: async () => ({}), forgotPasswordAction: async () => ({}),
  resetPasswordAction: async () => ({}), resendVerificationAction: async () => ({}),
}));

describe("legal + public copy", () => {
  it("register checkbox links to terms, privacy and risk disclosure", async () => {
    const { RegisterForm } = await import("@/components/auth/forms");
    render(<RegisterForm />);
    expect(screen.getByRole("link", { name: "Terms and Conditions" })).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "Risk Disclosure" })).toHaveAttribute("href", "/risk-disclosure");
  });

  it("register shows the invite-code field only when the beta flag is on", async () => {
    const { RegisterForm } = await import("@/components/auth/forms");
    const { unmount } = render(<RegisterForm />);
    expect(document.querySelector("#invite")).toBeNull();
    unmount();
    render(<RegisterForm inviteOnly />);
    expect(document.querySelector("#invite")).not.toBeNull();
  });

  it.each([["terms"], ["privacy"], ["risk-disclosure"]])("/%s is marked DRAFT - pending legal review", async (p) => {
    const mod = await import(`@/app/${p}/page`);
    render(<mod.default />);
    expect(screen.getByText(/DRAFT — pending legal review/)).toBeInTheDocument();
  });

  it("pricing: INDICATOR and MANUAL available (no Coming soon)", async () => {
    const mod = await import("@/app/pricing/page");
    render(<mod.default />);
    expect(screen.getAllByText(/INDICATOR mode/)[0].closest("li")).not.toHaveTextContent("Coming soon");
    expect(screen.getAllByText(/MANUAL mode/)[0].closest("li")).not.toHaveTextContent("Coming soon");
    expect(screen.getAllByText(/AUTO mode/)[0].closest("li")).not.toHaveTextContent("Coming soon");
  });

  it("pricing shows the owner-approved prices and says payments are not open", async () => {
    const mod = await import("@/app/pricing/page");
    const { container } = render(<mod.default />);
    const t = container.textContent ?? "";
    for (const v of ["RM49", "RM79", "RM490", "RM790", "RM40"]) expect(t).toContain(v);
    expect(t).toMatch(/Payments are not open yet/);
    expect(t).not.toMatch(/IB Partner|To be announced|RM99|RM159|RM69/);
  });

  it("no stale Phase 2 copy; FAQ says broker passwords are never stored", () => {
    expect(JSON.stringify(faqs) + buildStatus.label).not.toMatch(/Phase 2/);
    const pw = faqs.find(([q]) => /broker password/i.test(q))![1];
    expect(pw).toMatch(/^Not if you run MT5 yourself/);
    expect(pw).toMatch(/encrypted in your browser/);
    expect(pw).not.toMatch(/encrypted at rest/);
    expect(buildStatus.liveTrading).toBe(false);
  });
});
