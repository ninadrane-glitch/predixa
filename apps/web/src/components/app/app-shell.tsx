"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  Bot,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  FileBarChart2,
  FileSpreadsheet,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu as MenuIcon,
  Package,
  Scale,
  Settings,
  ShieldAlert,
  Table2,
  TrendingDown,
  TrendingUp,
  Users,
  Warehouse,
  Workflow,
  X,
} from "lucide-react";
import type { OrgRole } from "@aii/shared";
import { cn } from "@/lib/utils";
import { BrandMark } from "../marketing/ui";
import { Menu } from "./menu";
import { useAppSession } from "./session-provider";

type NavSection =
  | "Overview"
  | "What to do"
  | "Plan & buy"
  | "Stock"
  | "Data"
  | "More"
  | "Workspace";

interface NavItem {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles?: readonly OrgRole[];
  section: NavSection;
}

// Grouped by the job the user is doing, not by feature family, and ordered the
// way the work flows: see the picture, act on what needs action, plan ahead,
// check stock, manage data, then the occasional tools. The two entries that
// duplicated a richer page (Stock Levels → Stock Matrix, SKUs → Products) were
// dropped from the rail; each parent page links to them so nothing is lost.
const NAV_ITEMS: readonly NavItem[] = [
  { href: "/app/dashboard", label: "Dashboard", icon: LayoutDashboard, section: "Overview" },
  { href: "/app/assistant", label: "AI Assistant", icon: Bot, section: "Overview" },
  { href: "/app/ai-operations", label: "AI Operations", icon: Workflow, section: "Overview" },

  { href: "/app/alerts", label: "Alerts", icon: AlertTriangle, section: "What to do" },
  { href: "/app/recommendations", label: "Recommendations", icon: Lightbulb, section: "What to do" },
  { href: "/app/stockout-intelligence", label: "Stockout Risk", icon: ShieldAlert, section: "What to do" },
  { href: "/app/excess-inventory", label: "Excess Inventory", icon: TrendingDown, section: "What to do" },

  { href: "/app/forecasting", label: "Demand Forecast", icon: TrendingUp, section: "Plan & buy" },
  { href: "/app/purchase-planning", label: "Purchase Planning", icon: ClipboardList, section: "Plan & buy" },

  { href: "/app/stock-matrix", label: "Stock Matrix", icon: Table2, section: "Stock" },
  { href: "/app/warehouse-intelligence", label: "Warehouses", icon: Warehouse, section: "Stock" },

  { href: "/app/data-imports", label: "Data Imports", icon: FileSpreadsheet, section: "Data" },
  { href: "/app/products", label: "Products", icon: Package, section: "Data" },
  { href: "/app/suppliers", label: "Suppliers", icon: Building2, section: "Data" },

  { href: "/app/execution-outcomes", label: "Outcomes", icon: CheckCircle2, section: "More" },
  { href: "/app/reconciliation", label: "Reconciliation", icon: Scale, section: "More" },
  { href: "/app/reports", label: "Reports", icon: FileBarChart2, section: "More" },

  { href: "/app/settings", label: "Settings", icon: Settings, section: "Workspace" },
  {
    href: "/app/team",
    label: "Team",
    icon: Users,
    section: "Workspace",
    roles: ["OWNER", "ADMIN", "MANAGER", "ANALYST", "VIEWER"],
  },
];

const SECTIONS: readonly NavSection[] = [
  "Overview",
  "What to do",
  "Plan & buy",
  "Stock",
  "Data",
  "More",
  "Workspace",
];

const HEADER_CONTROL =
  "inline-flex items-center gap-1.5 rounded-lg border border-(--border) bg-(--surface) text-xs font-medium text-(--foreground) transition-all duration-150 hover:border-(--border-strong) hover:bg-(--surface-subtle) hover:shadow-sm sm:gap-2";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, switchOrganization, logout } = useAppSession();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [switchingOrg, setSwitchingOrg] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Escape closes the drawer, and the page underneath must not scroll while it
  // is open or the drawer appears to drift.
  useEffect(() => {
    if (!mobileOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMobileOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [mobileOpen]);

  const activeOrg = user?.activeOrganization ?? null;
  const activeRole = activeOrg?.role ?? "VIEWER";

  const visibleNav = NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(activeRole));

  const pathParts = pathname
    .replace(/^\/app\/?/, "")
    .split("/")
    .filter(Boolean);

  async function handleSwitchOrg(organizationId: string) {
    setSwitchingOrg(true);
    try {
      await switchOrganization(organizationId);
    } finally {
      setSwitchingOrg(false);
    }
  }

  function renderNavList() {
    return (
      <div className="space-y-5 px-3 py-4">
        {SECTIONS.map((section) => {
          const items = visibleNav.filter((item) => item.section === section);
          if (items.length === 0) return null;
          return (
            <div key={section}>
              <p className="px-3 text-[10px] font-semibold uppercase tracking-widest text-(--sidebar-text-muted)">
                {section}
              </p>
              <ul className="mt-1.5 space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active =
                    pathname === item.href ||
                    (item.href !== "/app/inventory" && pathname.startsWith(`${item.href}/`));
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors duration-150",
                          "before:absolute before:left-0 before:top-1/2 before:h-5 before:w-0.75 before:-translate-y-1/2 before:rounded-r-full before:bg-(--sidebar-accent) before:transition-opacity before:duration-150",
                          active
                            ? "bg-(--sidebar-surface-active) text-(--sidebar-text-active) before:opacity-100"
                            : "text-(--sidebar-text) before:opacity-0 hover:bg-(--sidebar-surface-hover) hover:text-(--sidebar-text-active)",
                        )}
                      >
                        <Icon
                          className={cn(
                            "h-4 w-4 shrink-0 transition-colors duration-150",
                            active ? "text-(--sidebar-accent)" : "text-(--sidebar-text-muted)",
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div data-app-theme="soft" className="flex min-h-screen bg-(--background)">
      {/* Desktop sidebar — white panel, pinned full height. The hairline on
          its right edge is all that separates it from the ground, which is
          what keeps the shell feeling like one surface rather than two. */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-(--sidebar-border) bg-(--sidebar-bg) lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-(--sidebar-border) px-5">
          <BrandMark />
          <span className="truncate text-sm font-semibold text-(--foreground)">
            Predixa
          </span>
        </div>
        <nav aria-label="Workspace navigation" className="scroll-quiet flex-1 overflow-y-auto">
          {renderNavList()}
        </nav>
        {activeOrg && (
          <div className="border-t border-(--sidebar-border) p-4 text-xs text-(--sidebar-text-muted)">
            <p className="font-medium text-(--sidebar-text)">
              {activeOrg.currencyCode} &bull; {activeOrg.timezone}
            </p>
            <p className="mt-0.5 font-mono">Role: {activeRole}</p>
          </div>
        )}
      </aside>

      {/* Mobile sidebar drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            data-no-press
            className="drawer-scrim fixed inset-0 bg-zinc-900/40 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="drawer-panel relative z-10 flex w-72 max-w-[85vw] flex-col bg-(--sidebar-bg) shadow-(--elev-overlay)">
            <div className="flex h-16 items-center justify-between border-b border-(--sidebar-border) px-4">
              <div className="flex items-center gap-2">
                <BrandMark />
                <span className="text-sm font-semibold text-(--foreground)">
                  Predixa
                </span>
              </div>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-1.5 text-(--sidebar-text) transition-colors duration-150 hover:bg-(--sidebar-surface-hover) hover:text-(--sidebar-text-active)"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav
              aria-label="Mobile workspace navigation"
              className="scroll-quiet flex-1 overflow-y-auto"
            >
              {renderNavList()}
            </nav>
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-(--border) bg-(--surface)/90 px-4 backdrop-blur-lg sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileOpen(true)}
              className={cn(HEADER_CONTROL, "h-9 w-9 justify-center lg:hidden")}
            >
              <MenuIcon className="h-4 w-4" />
            </button>

            <nav
              aria-label="Breadcrumbs"
              className="hidden items-center gap-1.5 text-[13px] text-(--foreground-muted) sm:flex"
            >
              <Link
                href="/app/dashboard"
                className="rounded transition-colors duration-150 hover:text-(--foreground)"
              >
                Home
              </Link>
              {pathParts.map((part, i) => (
                <span key={part} className="inline-flex items-center gap-1.5">
                  <ChevronRight className="h-3 w-3 text-(--border-strong)" />
                  <span
                    className={cn(
                      "capitalize",
                      i === pathParts.length - 1
                        ? "font-medium text-(--foreground)"
                        : "text-(--foreground-muted)",
                    )}
                  >
                    {part.replace(/-/g, " ").replace(/^ai\b/, "AI")}
                  </span>
                </span>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2.5 max-[359px]:gap-2">
            {/* Organization switcher */}
            <Menu
              label="Switch organization"
              panelClassName="w-72"
              triggerClassName={cn(
                HEADER_CONTROL,
                "max-w-36.25 px-2.5 py-1.5 max-[359px]:max-w-31 sm:max-w-50 sm:px-3",
              )}
              trigger={
                <>
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-(--accent-primary) opacity-80" />
                  <span className="truncate">
                    {activeOrg?.organizationName ?? "Select Organization"}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-(--foreground-subtle)" />
                </>
              }
            >
              {user ? (
                <>
                  <p className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-(--foreground-subtle)">
                    Organizations ({user.memberships.length})
                  </p>
                  <div className="space-y-1">
                    {user.memberships.map((m) => {
                      const isCurrent = m.organizationId === activeOrg?.organizationId;
                      return (
                        <button
                          key={m.organizationId}
                          type="button"
                          role="menuitem"
                          disabled={switchingOrg || isCurrent}
                          onClick={() => void handleSwitchOrg(m.organizationId)}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors duration-150",
                            isCurrent
                              ? "bg-(--accent-primary-soft) font-semibold text-(--accent-primary-hover)"
                              : "text-(--foreground-muted) hover:bg-(--surface-subtle)",
                          )}
                        >
                          <div className="min-w-0">
                            <p className="truncate">{m.organizationName}</p>
                            <p className="font-mono text-[11px] text-(--foreground-subtle)">
                              {m.role} &bull; {m.currencyCode}
                            </p>
                          </div>
                          {isCurrent && <span className="shrink-0 text-[11px]">Active</span>}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-2 border-t border-(--border) pt-2">
                    <Link
                      href="/onboarding"
                      role="menuitem"
                      className="block rounded-lg px-2.5 py-1.5 text-xs font-medium text-(--accent-primary-hover) transition-colors duration-150 hover:bg-(--surface-subtle)"
                    >
                      Run Onboarding Setup
                    </Link>
                  </div>
                </>
              ) : null}
            </Menu>

            {/* Route back to the public site (previously in the app layout bar) */}
            <Link
              href="/"
              className="hidden rounded-lg px-2.5 py-1.5 text-xs font-medium text-(--foreground-muted) transition-colors duration-150 hover:bg-(--surface-subtle) hover:text-(--foreground) md:inline-flex"
            >
              Public site
            </Link>

            {/* Notifications entry point */}
            <Link
              href="/app/alerts"
              aria-label="Notifications and alerts"
              className={cn(HEADER_CONTROL, "pressable h-9 w-9 justify-center text-(--foreground-muted)")}
            >
              <Bell className="h-4 w-4" />
            </Link>

            {/* User menu */}
            <Menu
              label="User menu"
              panelClassName="w-60"
              triggerClassName={cn(HEADER_CONTROL, "px-2.5 py-1.5 sm:px-3")}
              trigger={
                <>
                  <span className="max-w-14 truncate sm:max-w-30">{user?.fullName}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-(--foreground-subtle)" />
                </>
              }
            >
              {user ? (
                <>
                  <div className="border-b border-(--border) px-2.5 py-2">
                    <p className="truncate text-xs font-semibold text-(--foreground)">{user.fullName}</p>
                    <p className="truncate text-[11px] text-(--foreground-subtle)">{user.email}</p>
                  </div>
                  <div className="mt-1 space-y-1">
                    <Link
                      href="/app/settings"
                      role="menuitem"
                      className="block rounded-lg px-2.5 py-1.5 text-xs text-(--foreground-muted) transition-colors duration-150 hover:bg-(--surface-subtle)"
                    >
                      Settings &amp; Profile
                    </Link>
                    <Link
                      href="/app/team"
                      role="menuitem"
                      className="block rounded-lg px-2.5 py-1.5 text-xs text-(--foreground-muted) transition-colors duration-150 hover:bg-(--surface-subtle)"
                    >
                      Team &amp; Invitations
                    </Link>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void logout()}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-red-400 transition-colors duration-150 hover:bg-red-500/10"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign out
                    </button>
                  </div>
                </>
              ) : null}
            </Menu>
          </div>
        </header>

        <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 overflow-x-hidden px-4 py-6 sm:px-8">
          <div key={pathname} className="enter-fade-up">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
