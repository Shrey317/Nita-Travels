"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useFleetNotifications } from "@/lib/hooks/use-fleet-notifications";
import { Menu, X, LogOut, CarFront, User } from "lucide-react";
import { cn } from "@/lib/utils";
import { navigationGroups, isNavigationActive } from "@/components/layout/nav-config";
import { signOutAction } from "@/app/(dashboard)/actions";

function NavSection({ collapsed, active, label, children }: { collapsed?: boolean; active: boolean; label: string; children: ReactNode }) {
  return collapsed ? <details open={active || undefined} className="space-y-1"><summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-muted">{label}</summary>{children}</details> : <div className="space-y-1">{children}</div>;
}

function NavLinks({
  onNavigate,
  isCollapsed = false,
  isAdmin = true,
}: {
  onNavigate?: () => void;
  isCollapsed?: boolean;
  isAdmin?: boolean;
}) {
  const pathname = usePathname();
  const { unreadData: notifications = [] } = useFleetNotifications();
  const isRtoRoute = pathname.startsWith("/rent-to-own");
  const scopedNotifications = notifications.filter((item) =>
    isRtoRoute ? item.href.startsWith("/rent-to-own") : !item.href.startsWith("/rent-to-own")
  );
  const count = (category: string) =>
    new Set(scopedNotifications.filter((item) => item.category === category && item.priority !== "info").map((item) => item.vehicleId)).size;
  const badges = {
    serviceCount: count("service"),
    mileageCount: count("mileage"),
    alertCount: isRtoRoute ? count("service") + count("mileage") + count("repairs") : count("insurance") + count("repairs"),
  };

  const visibleGroups = navigationGroups(pathname).map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.adminOnly || isAdmin),
  })).filter((group) => group.items.length > 0);

  return (
    <nav className="flex-1 space-y-6 overflow-y-auto px-4 py-6 custom-scrollbar" aria-label="Main navigation">
      {visibleGroups.map((group) => (
        <NavSection key={group.label} label={group.label} collapsed={group.collapsed} active={group.items.some(item => isNavigationActive(pathname, item.href))}>
          {!isCollapsed && !group.collapsed && (
            <div className="mb-2 px-3 text-[11px] font-bold uppercase tracking-wider text-muted">
              {group.label}
            </div>
          )}
          {group.items.map((item) => {
            const active = isNavigationActive(pathname, item.href);
            const Icon = item.icon;

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-label={item.label}
                title={isCollapsed ? item.label : undefined}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group relative flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  active
                    ? "bg-gradient-to-r from-primary/20 to-transparent text-ink"
                    : "text-muted hover:bg-white/5 hover:text-ink",
                  isCollapsed && "justify-center px-0"
                )}
              >
                {active && (
                  <span className="absolute left-0 top-1/2 h-7 w-1 -translate-y-1/2 rounded-r-full bg-primary shadow-[0_0_10px_rgba(47,107,255,0.5)]" />
                )}

                <Icon
                  className={cn(
                    "shrink-0 transition-colors",
                    active ? "text-primary" : "text-muted group-hover:text-ink",
                    isCollapsed ? "h-5 w-5" : "h-[18px] w-[18px]"
                  )}
                  aria-hidden="true"
                />

                {!isCollapsed && <span className="truncate flex-1">{item.label}</span>}

                {!isCollapsed && (item.href === "/service" || item.href === "/rent-to-own/service") && badges?.serviceCount > 0 && (
                  <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-700 px-1.5 text-[11px] font-bold text-white shadow-sm">
                    {badges.serviceCount}
                  </span>
                )}
                {!isCollapsed && (item.href === "/mileage" || item.href === "/rent-to-own/mileage") && badges?.mileageCount > 0 && (
                  <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-300 px-1.5 text-[11px] font-bold text-slate-950 shadow-sm">
                    {badges.mileageCount}
                  </span>
                )}
                {!isCollapsed && (item.href === "/alerts" || item.href === "/rent-to-own/alerts") && badges?.alertCount > 0 && (
                  <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-700 px-1.5 text-[11px] font-bold text-white shadow-sm">
                    {badges.alertCount}
                  </span>
                )}

                {isCollapsed && (item.href === "/service" || item.href === "/rent-to-own/service") && badges?.serviceCount > 0 && (
                  <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-status-error" />
                )}
                {isCollapsed && (item.href === "/mileage" || item.href === "/rent-to-own/mileage") && badges?.mileageCount > 0 && (
                  <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-status-warning" />
                )}
              </Link>
            );
          })}
        </NavSection>
      ))}
    </nav>
  );
}

function UserBlock({
  isCollapsed = false,
  isAdmin = true,
  userName = "admin",
  userEmail,
}: {
  isCollapsed?: boolean;
  isAdmin?: boolean;
  userName?: string;
  userEmail?: string;
}) {
  const roleLabel = isAdmin ? "Administrator" : "Staff User";
  return (
    <div className="border-t border-border-subtle p-4">
      <div className={cn("flex items-center gap-3", isCollapsed && "justify-center")}>
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-elevated border border-border-subtle shadow-sm">
          <User className="h-5 w-5 text-muted" />
        </div>
        {!isCollapsed && (
          <div className="flex flex-1 flex-col overflow-hidden">
            <span className="truncate text-sm font-semibold text-ink">{userName}</span>
            <span className="truncate text-xs text-muted">{userEmail ? `${roleLabel} · ${userEmail}` : roleLabel}</span>
          </div>
        )}
      </div>
      <form action={signOutAction} className={cn("mt-4", isCollapsed && "flex justify-center")}>
        <button
          type="submit"
          aria-label="Sign Out"
          className={cn(
            "flex h-10 items-center gap-2 rounded-xl text-sm font-medium text-muted transition-colors hover:bg-white/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
            isCollapsed ? "w-10 justify-center" : "w-full px-3"
          )}
        >
          <LogOut className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
          {!isCollapsed && <span>Sign Out</span>}
        </button>
      </form>
    </div>
  );
}

export function Sidebar({
  isAdmin = true,
  userName = "admin",
  userEmail,
}: {
  isAdmin?: boolean;
  userName?: string;
  userEmail?: string;
} = {}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isCollapsed] = useState(false);

  return (
    <>
      <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <div className="flex h-[72px] items-center justify-between border-b border-border-subtle bg-surface-sidebar px-4 md:hidden">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-gradient-to-br from-primary to-brand-blueAccent shadow-soft">
              <CarFront className="h-5 w-5 text-ink" />
            </div>
            <div>
              <div className="text-[15px] font-bold tracking-tight text-ink leading-tight">Nita Travels</div>
              <div className="text-[10px] font-medium text-primary leading-tight">Fleet Management System</div>
            </div>
          </div>
          <DialogPrimitive.Trigger asChild>
            <button
              type="button"
              aria-label="Open navigation menu"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-muted hover:bg-white/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Menu className="h-5 w-5" />
            </button>
          </DialogPrimitive.Trigger>
        </div>

        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm md:hidden" />
          <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 flex w-[280px] flex-col bg-surface-sidebar shadow-2xl outline-none data-[state=open]:animate-slide-in-left md:hidden">
            <DialogPrimitive.Title className="sr-only">Navigation menu</DialogPrimitive.Title>
            <div className="flex h-[72px] items-center justify-between border-b border-border-subtle px-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-gradient-to-br from-primary to-brand-blueAccent shadow-soft">
                  <CarFront className="h-5 w-5 text-ink" />
                </div>
                <div>
                  <div className="text-[15px] font-bold tracking-tight text-ink leading-tight">Nita Travels</div>
                  <div className="text-[10px] font-medium text-primary leading-tight">Fleet Management System</div>
                </div>
              </div>
              <DialogPrimitive.Close asChild>
                <button
                  type="button"
                  aria-label="Close navigation menu"
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-muted hover:bg-white/10 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <X className="h-5 w-5" />
                </button>
              </DialogPrimitive.Close>
            </div>
            <NavLinks onNavigate={() => setMobileOpen(false)} isAdmin={isAdmin} />
            <UserBlock isAdmin={isAdmin} userName={userName} userEmail={userEmail} />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border-subtle bg-surface-sidebar transition-all duration-300 md:flex",
          isCollapsed ? "w-[80px]" : "w-[260px]"
        )}
      >
        <div className="flex h-[72px] shrink-0 items-center border-b border-border-subtle px-4">
          <div className={cn("flex items-center gap-3 overflow-hidden", isCollapsed && "justify-center w-full")}>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-gradient-to-br from-primary to-brand-blueAccent shadow-[0_0_15px_rgba(47,107,255,0.3)]">
              <CarFront className="h-5 w-5 text-ink" />
            </div>
            {!isCollapsed && (
              <div className="flex flex-col whitespace-nowrap animate-fade-in">
                <span className="text-[15px] font-bold tracking-tight text-ink leading-tight">Nita Travels</span>
                <span className="text-[10px] font-medium text-primary leading-tight">Fleet Management System</span>
              </div>
            )}
          </div>
        </div>

        <NavLinks isCollapsed={isCollapsed} isAdmin={isAdmin} />
        <UserBlock isCollapsed={isCollapsed} isAdmin={isAdmin} userName={userName} userEmail={userEmail} />
      </aside>
    </>
  );
}
