export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import Link from "next/link";
import {
  ShieldCheck,
  Download,
  Clock,
  Users,
  Activity,
  DatabaseBackup,
  Search,
} from "lucide-react";
import { isAdminSession } from "@/lib/api-response";
import {
  getAuditTrail,
  AUDIT_SCOPES,
  AUDIT_SCOPE_LABELS,
} from "@/lib/audit";
import { calendarDateSchema } from "@/lib/schemas/common.schema";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { formatDate } from "@/lib/format";

interface AuditPageProps {
  searchParams: Promise<{
    scope?: string;
    actor?: string;
    search?: string;
    dateFrom?: string;
    dateTo?: string;
    page?: string;
  }>;
}

function actionBadgeClass(action: string): string {
  if (action.includes("CREATED") || action.includes("APPROVED") || action.includes("COMPLETED")) {
    return "bg-status-success/10 text-status-success border-status-success/20";
  }
  if (action.includes("DELETED") || action.includes("REJECTED") || action.includes("REVERSED")) {
    return "bg-status-error/10 text-status-error border-status-error/20";
  }
  return "bg-primary/10 text-primary border-primary/20";
}

export default async function AuditTrailPage(props: AuditPageProps) {
  const isAdmin = await isAdminSession();
  if (!isAdmin) redirect("/");

  const sp = await props.searchParams;
  const pageCandidate = Number(sp.page || 1);
  const page =
    Number.isSafeInteger(pageCandidate) && pageCandidate > 0
      ? Math.min(pageCandidate, 100000)
      : 1;

  const dateFromParsed = sp.dateFrom ? calendarDateSchema.safeParse(sp.dateFrom) : null;
  const dateToParsed = sp.dateTo ? calendarDateSchema.safeParse(sp.dateTo) : null;

  const result = await getAuditTrail({
    scope: sp.scope,
    actor: sp.actor,
    search: sp.search?.trim() || undefined,
    dateFrom: dateFromParsed?.success ? dateFromParsed.data : undefined,
    dateTo: dateToParsed?.success ? dateToParsed.data : undefined,
    page,
    limit: 25,
  });

  const exportParams = new URLSearchParams();
  if (sp.scope) exportParams.set("scope", sp.scope);
  if (sp.actor) exportParams.set("actor", sp.actor);
  if (sp.search) exportParams.set("search", sp.search);
  if (sp.dateFrom) exportParams.set("dateFrom", sp.dateFrom);
  if (sp.dateTo) exportParams.set("dateTo", sp.dateTo);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Trail & Activity Log"
        description="Immutable ledger of every transaction, mileage log, vehicle update, approval, and automated backup across Nita Travels."
      >
        <Button asChild variant="outline">
          <Link href="/backups">
            <DatabaseBackup className="h-4 w-4" aria-hidden="true" />
            Backup Center
          </Link>
        </Button>
        <Button asChild variant="outline">
          <a href={`/api/audit/export?${exportParams.toString()}`}>
            <Download className="h-4 w-4" aria-hidden="true" />
            Export Audit CSV
          </a>
        </Button>
      </PageHeader>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4 border-border-subtle bg-card shadow-card-elevated">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              Total Logged Events
            </span>
            <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold font-mono-figures text-ink">
            {result.stats.totalEvents.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-muted">Permanent tamper-evident history</p>
        </Card>

        <Card className="p-4 border-border-subtle bg-card shadow-card-elevated">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              Today&apos;s Activity
            </span>
            <Activity className="h-4 w-4 text-status-success" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold font-mono-figures text-ink">
            {result.stats.todayEvents.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-muted">Actions recorded since midnight SAST</p>
        </Card>

        <Card className="p-4 border-border-subtle bg-card shadow-card-elevated">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              Tracked Actors
            </span>
            <Users className="h-4 w-4 text-primary" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-bold font-mono-figures text-ink">
            {result.stats.uniqueActors.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-muted">Admin, staff managers &amp; system jobs</p>
        </Card>

        <Card className="p-4 border-border-subtle bg-card shadow-card-elevated">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              Last Verified Backup
            </span>
            <Clock className="h-4 w-4 text-primary" aria-hidden="true" />
          </div>
          <p className="mt-2 text-lg font-bold text-ink">
            {result.stats.lastBackupAt
              ? formatDate(result.stats.lastBackupAt)
              : "Ready to run"}
          </p>
          <p className="mt-1 text-xs text-muted">
            <Link href="/backups" className="text-primary hover:underline">
              Manage scheduled backups →
            </Link>
          </p>
        </Card>
      </div>

      <form
        method="GET"
        action="/audit"
        className="rounded-xl border border-border-subtle bg-card p-4 shadow-card-elevated"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="audit-scope" className="mb-1 block text-xs font-semibold text-ink-secondary">
              Module / Scope
            </label>
            <select
              id="audit-scope"
              name="scope"
              defaultValue={sp.scope ?? "ALL"}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-ink"
            >
              <option value="ALL">All Modules</option>
              {AUDIT_SCOPES.map((s) => (
                <option key={s} value={s}>
                  {AUDIT_SCOPE_LABELS[s] ?? s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="audit-actor" className="mb-1 block text-xs font-semibold text-ink-secondary">
              User / Actor
            </label>
            <select
              id="audit-actor"
              name="actor"
              defaultValue={sp.actor ?? "ALL"}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-ink"
            >
              <option value="ALL">All Users</option>
              {result.actors.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="audit-from" className="mb-1 block text-xs font-semibold text-ink-secondary">
              From Date
            </label>
            <input
              id="audit-from"
              type="date"
              name="dateFrom"
              defaultValue={sp.dateFrom ?? ""}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-ink"
            />
          </div>

          <div>
            <label htmlFor="audit-to" className="mb-1 block text-xs font-semibold text-ink-secondary">
              To Date
            </label>
            <input
              id="audit-to"
              type="date"
              name="dateTo"
              defaultValue={sp.dateTo ?? ""}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-ink"
            />
          </div>

          <div>
            <label htmlFor="audit-search" className="mb-1 block text-xs font-semibold text-ink-secondary">
              Search Record / Action
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted" />
              <input
                id="audit-search"
                type="text"
                name="search"
                placeholder="CR01, CREATED, id…"
                defaultValue={sp.search ?? ""}
                className="h-10 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm text-ink"
              />
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-end gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/audit">Reset Filters</Link>
          </Button>
          <Button type="submit" size="sm">
            Apply Filters
          </Button>
        </div>
      </form>

      {result.items.length === 0 ? (
        <EmptyState
          title="No audit events match your filter"
          description="Try broadening your date range or module filter. New transactions, mileage entries, vehicle updates, and backups appear here automatically."
          icon={ShieldCheck}
        />
      ) : (
        <div className="rounded-xl border border-border-subtle bg-card overflow-x-auto shadow-card-elevated">
          <Table className="min-w-[880px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent bg-surface-elevated/50">
                <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                  Date &amp; Time
                </TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                  Actor
                </TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                  Module
                </TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                  Action
                </TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                  Record
                </TableHead>
                <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                  Activity Details
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-border-subtle">
              {result.items.map((item) => (
                <TableRow key={item.id} className="hover:bg-surface-elevated/50 transition-colors">
                  <TableCell className="whitespace-nowrap text-xs text-ink-secondary">
                    <div className="font-medium text-ink">{formatDate(item.createdAt)}</div>
                    <div className="font-mono text-[11px] text-muted">
                      {item.createdAt.toISOString().slice(11, 19)} UTC
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <div className="text-sm font-semibold text-ink">{item.actorName}</div>
                    <span className="inline-flex items-center rounded bg-surface-elevated px-1.5 py-0.5 text-[10px] font-semibold text-muted border border-border-subtle">
                      {item.actorRole}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <span className="inline-flex items-center rounded-md bg-surface-elevated px-2 py-0.5 text-xs font-semibold text-ink-secondary border border-border-subtle">
                      {item.scopeLabel}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${actionBadgeClass(
                        item.action
                      )}`}
                    >
                      {item.action.replace(/_/g, " ")}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-xs text-ink-secondary">
                    {item.recordId.length > 16 ? `${item.recordId.slice(0, 14)}…` : item.recordId}
                  </TableCell>
                  <TableCell className="max-w-md text-sm text-ink-secondary">
                    {item.summary}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Pagination page={result.page} limit={result.limit} total={result.total} />
    </div>
  );
}
