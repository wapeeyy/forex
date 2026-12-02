"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bot, CreditCard, LayoutDashboard, LineChart, LogOut, Menu, MousePointerClick, Server, Settings, Shield, ShieldAlert, User, Wallet, Users, ScrollText } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const customerNav = [
  { href: "/app/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/app/auto", label: "AUTO", icon: Bot },
  { href: "/app/indicator", label: "INDICATOR", icon: LineChart },
  { href: "/app/manual", label: "MANUAL", icon: MousePointerClick },
  { href: "/app/accounts", label: "Trading accounts", icon: Wallet },
  { href: "/app/risk", label: "Risk", icon: ShieldAlert },
  { href: "/app/billing", label: "Subscription", icon: CreditCard },
  { href: "/app/profile", label: "Profile", icon: User },
  { href: "/app/settings", label: "Settings", icon: Settings },
];
const adminNav = [
  { href: "/admin/dashboard", label: "Admin overview", icon: Shield },
  { href: "/admin/users", label: "Users", icon: Users },
  { href: "/admin/workers", label: "Workers", icon: Server },
  { href: "/admin/billing", label: "Billing & IB", icon: CreditCard },
  { href: "/admin/settings", label: "Roles & audit", icon: ScrollText },
];

export interface ShellUser { name: string; email: string; roleLabel: string; isAdmin: boolean; }

function NavList({ items, path, onNavigate }: { items: typeof customerNav; path: string; onNavigate?: boolean }) {
  return (
    <ul className="grid gap-0.5">
      {items.map((i) => {
        const active = path === i.href || path.startsWith(i.href + "/");
        const link = (
          <Link href={i.href} aria-current={active ? "page" : undefined}
            className={cn("flex items-center gap-3 rounded-md px-3 py-2.5 text-[13.5px] transition-colors",
              active ? "bg-surface-2 text-foreground" : "text-muted hover:bg-surface-2/60 hover:text-foreground")}>
            <i.icon className={cn("size-4", active && "text-accent")} aria-hidden />
            {i.label}
          </Link>
        );
        return <li key={i.href}>{onNavigate ? <SheetClose asChild>{link}</SheetClose> : link}</li>;
      })}
    </ul>
  );
}

function Sidebar({ user, path, mobile }: { user: ShellUser; path: string; mobile?: boolean }) {
  return (
    <div className="flex h-full flex-col">
      <Link href="/app/dashboard" aria-label="APEX dashboard" className="px-3"><Logo /></Link>
      <nav aria-label="Application" className="mt-8 grid gap-6">
        <NavList items={customerNav} path={path} onNavigate={mobile} />
        {user.isAdmin && (
          <div>
            <p className="eyebrow mb-2 px-3 !text-[10px]">Administration</p>
            <NavList items={adminNav} path={path} onNavigate={mobile} />
          </div>
        )}
      </nav>
      <div className="mt-auto border-t border-border px-3 pt-4 pb-[env(safe-area-inset-bottom)]">
        <p className="truncate text-sm font-medium">{user.name}</p>
        <p className="truncate text-xs text-subtle">{user.email}</p>
        <Badge className="mt-2">{user.roleLabel}</Badge>
        <form action="/auth/signout" method="post" className="mt-4">
          <Button type="submit" variant="ghost" size="sm" className="w-full justify-start px-0 hover:bg-transparent">
            <LogOut /> Sign out
          </Button>
        </form>
      </div>
    </div>
  );
}

export function AppShell({ user, banner, children }: { user: ShellUser; banner?: React.ReactNode; children: React.ReactNode }) {
  const path = usePathname() ?? "";
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="sticky top-0 hidden h-dvh border-r border-border px-3 py-6 lg:block">
        <Sidebar user={user} path={path} />
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-background/85 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-md lg:hidden">
          <Link href="/app/dashboard" aria-label="APEX dashboard"><Logo /></Link>
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Open navigation"><Menu className="!size-5" /></Button>
            </SheetTrigger>
            <SheetContent className="px-3">
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <SheetDescription className="sr-only">Application pages</SheetDescription>
              <Sidebar user={user} path={path} mobile />
            </SheetContent>
          </Sheet>
        </header>
        {banner}
        <main id="app-main" className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-10 lg:py-12">{children}</main>
      </div>
    </div>
  );
}

