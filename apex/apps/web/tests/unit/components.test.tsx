import { render, screen } from "@testing-library/react";
import { StatusBadge } from "@/components/site/status-badge";
import { TerminalPreview } from "@/components/site/terminal-preview";
import { ExecutionFlow, executionHops } from "@/components/site/execution-flow";
import { mainNav } from "@/lib/site";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

describe("components", () => {
  it("StatusBadge renders the state text and tone", () => {
    render(<StatusBadge state="DISCONNECTED" />);
    const el = screen.getByText("DISCONNECTED");
    expect(el).toHaveAttribute("data-state", "DISCONNECTED");
  });

  it("TerminalPreview always carries a demo label", () => {
    const { container } = render(<TerminalPreview />);
    expect(container.querySelector("[data-demo-label]")).not.toBeNull();
    expect(screen.getByText(/not live/i)).toBeInTheDocument();
  });

  it("ExecutionFlow shows all eight hops in order, ending at the broker", () => {
    render(<ExecutionFlow />);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(8);
    expect(executionHops[0].name).toMatch(/iPhone/);
    expect(items[7]).toHaveTextContent("Broker");
  });

  it("SiteHeader exposes every main nav link", async () => {
    const { SiteHeader } = await import("@/components/site/site-header");
    render(<SiteHeader />);
    for (const item of mainNav) {
      expect(screen.getAllByRole("link", { name: item.label })[0]).toHaveAttribute("href", item.href);
    }
    expect(screen.getByRole("button", { name: /open menu/i })).toBeInTheDocument();
  });
});
