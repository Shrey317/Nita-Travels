"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, Calendar, CheckCircle2, Gauge, RefreshCw, TrendingUp } from "lucide-react";
import {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import { formatKm, formatDate } from "@/lib/format";
import {
  MONTHLY_MILEAGE_LIMIT,
  type FleetMonthlyAllowanceSummary,
} from "@/lib/monthly-mileage";

interface LatestMileageTableProps {
  summary: FleetMonthlyAllowanceSummary;
  viewAllHref?: string;
}

/**
 * Top Active Fleet table showing each car's latest odometer reading alongside its
 * calendar-month distance against the 8,000 km monthly allowance (auto-resets on
 * the 1st of every calendar month; exceeding 8,000 km flags a driver fine).
 */
export function LatestMileageTable({ summary, viewAllHref }: LatestMileageTableProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { monthInfo, availableMonths, rows } = summary;

  function handleMonthChange(nextMonth: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (nextMonth === availableMonths[0]?.monthKey) {
      params.delete("allowanceMonth");
    } else {
      params.set("allowanceMonth", nextMonth);
    }
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  return (
    <section
      aria-label="Monthly 8,000 km mileage allowance"
      className="rounded-xl border border-border-subtle bg-card shadow-card-elevated overflow-hidden"
    >
      {/* Header & Month Selector */}
      <div className="flex flex-col gap-3 border-b border-border-subtle bg-gradient-to-r from-surface-elevated/60 to-transparent p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Gauge className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="text-lg font-bold tracking-tight text-ink">
              Active Fleet — Monthly Mileage Allowance (8,000 km)
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Resets 1st of every month
            </span>
          </div>
          <p className="text-xs text-muted">
            {monthInfo.monthLabel} · Each car averages up to{" "}
            <strong className="text-ink-secondary">
              {MONTHLY_MILEAGE_LIMIT.toLocaleString("en-ZA")} km/month
            </strong>{" "}
            (~{Math.round(MONTHLY_MILEAGE_LIMIT / monthInfo.daysInMonth)} km/day). Driving over{" "}
            8,000 km in a calendar month incurs a driver fine.{" "}
            {monthInfo.isCurrentMonth
              ? `Next reset: ${monthInfo.nextResetLabel} (${monthInfo.daysRemaining} day${monthInfo.daysRemaining === 1 ? "" : "s"} left).`
              : `Completed month — limit reset on ${monthInfo.nextResetLabel}.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs font-medium text-ink-secondary">
            <Calendar className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            <span className="sr-only">Allowance month</span>
            <select
              aria-label="Select monthly allowance month"
              value={monthInfo.monthKey}
              onChange={(e) => handleMonthChange(e.target.value)}
              className="h-9 rounded-lg border border-border-subtle bg-surface-elevated px-3 text-xs font-medium text-ink outline-none focus:border-primary"
            >
              {availableMonths.map((m) => (
                <option key={m.monthKey} value={m.monthKey}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          {viewAllHref && (
            <Link
              href={viewAllHref}
              className="inline-flex h-9 items-center rounded-lg border border-border-subtle bg-surface-elevated px-3 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors"
            >
              Full mileage log →
            </Link>
          )}
        </div>
      </div>

      {/* Fleet Monthly Summary Strip */}
      <div className="grid grid-cols-2 gap-3 border-b border-border-subtle bg-surface-elevated/25 p-4 lg:grid-cols-4">
        <div className="rounded-lg border border-border-subtle bg-card p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Fleet Avg / Car ({monthInfo.monthLabel.split(" ")[0]})
          </p>
          <p className="mt-1 text-lg font-bold font-mono-figures text-ink">
            {summary.fleetAvgMonthKm.toLocaleString("en-ZA")}{" "}
            <span className="text-xs font-normal text-muted">/ 8,000 km</span>
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            {summary.fleetAvgUsagePercent}% of monthly allowance used
          </p>
        </div>

        <div
          className={`rounded-lg border p-3 ${
            summary.overLimitCount > 0
              ? "border-status-error/30 bg-status-error/5"
              : "border-border-subtle bg-card"
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Over 8,000 km (Fine Due)
          </p>
          <p
            className={`mt-1 text-lg font-bold font-mono-figures ${
              summary.overLimitCount > 0 ? "text-status-error" : "text-status-success"
            }`}
          >
            {summary.overLimitCount} {summary.overLimitCount === 1 ? "car" : "cars"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            {summary.overLimitCount > 0
              ? `+${summary.totalOverLimitKm.toLocaleString("en-ZA")} km billable excess`
              : "No driver fines this month"}
          </p>
        </div>

        <div className="rounded-lg border border-border-subtle bg-card p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            High Pace / Watch
          </p>
          <p
            className={`mt-1 text-lg font-bold font-mono-figures ${
              summary.warningCount > 0 ? "text-status-warning" : "text-ink"
            }`}
          >
            {summary.warningCount} {summary.warningCount === 1 ? "car" : "cars"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            Approaching or pacing above 8,000 km
          </p>
        </div>

        <div className="rounded-lg border border-border-subtle bg-card p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Monthly Reset Cycle
          </p>
          <p className="mt-1 text-lg font-bold text-ink">
            {monthInfo.isCurrentMonth
              ? `Day ${monthInfo.daysElapsed} / ${monthInfo.daysInMonth}`
              : "Month Closed"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            {monthInfo.isCurrentMonth
              ? `Resets to 0 km on ${monthInfo.nextResetLabel}`
              : `Reset on ${monthInfo.nextResetLabel}`}
          </p>
        </div>
      </div>

      {/* Main Fleet Table */}
      <div className="overflow-x-auto">
        <Table className="min-w-[920px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent bg-surface-elevated/50">
              <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                Vehicle
              </TableHead>
              <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                Registration
              </TableHead>
              <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                Latest KM
              </TableHead>
              <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                Month Driven / 8,000 km
              </TableHead>
              <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                Avg / Day &amp; Pace
              </TableHead>
              <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                Remaining / Excess
              </TableHead>
              <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                8,000 km Status &amp; Fines
              </TableHead>
              <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                Last Updated
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="divide-y divide-border-subtle">
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="h-20 text-center text-sm text-muted">
                  No active vehicles found.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((v) => {
                const m = v.monthly;
                const barWidth = Math.min(m.usagePercent, 100);
                const barColor =
                  m.status === "OVER_LIMIT"
                    ? "bg-status-error"
                    : m.status === "WARNING"
                      ? "bg-status-warning"
                      : "bg-status-success";

                return (
                  <TableRow
                    key={v.id}
                    className={`transition-colors ${
                      m.monthOver
                        ? "bg-status-error/5 hover:bg-status-error/10"
                        : "hover:bg-surface-elevated/50"
                    }`}
                  >
                    <TableCell className="whitespace-nowrap">
                      <Link
                        href={`/vehicles/${v.id}`}
                        className="font-bold text-primary hover:underline"
                      >
                        {v.id}
                      </Link>
                      <div className="text-[11px] text-muted">
                        {v.make} {v.model}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-ink-secondary">
                      {v.registration}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right font-mono-figures text-sm text-ink">
                      {formatKm(v.currentMileageKm)}
                    </TableCell>
                    <TableCell className="min-w-[200px]">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span
                          className={`font-mono-figures font-bold ${
                            m.monthOver ? "text-status-error" : "text-ink"
                          }`}
                        >
                          {m.monthKm.toLocaleString("en-ZA")} km
                        </span>
                        <span className="font-mono-figures text-[11px] text-muted">
                          {m.usagePercent}% of 8,000
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-surface-elevated">
                        <div
                          className={`h-full rounded-full transition-all ${barColor}`}
                          style={{ width: `${barWidth}%` }}
                        />
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right font-mono-figures text-xs">
                      <div className="font-semibold text-ink">
                        {m.averagePerDay.toLocaleString("en-ZA")} km/day
                      </div>
                      <div className="text-[11px] text-muted">
                        {monthInfo.isCurrentMonth && m.monthKm > 0
                          ? `Est. ${m.projectedMonthKm.toLocaleString("en-ZA")} km/mo`
                          : `Target ≤ ${m.targetPerDay} km/day`}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right font-mono-figures text-sm">
                      {m.monthOver ? (
                        <div>
                          <span className="font-bold text-status-error">
                            +{m.overByKm.toLocaleString("en-ZA")} km over
                          </span>
                          <div className="text-[11px] text-status-error/80">
                            Exceeds 8,000 km
                          </div>
                        </div>
                      ) : (
                        <div>
                          <span className="font-semibold text-status-success">
                            {m.remainingKm.toLocaleString("en-ZA")} km left
                          </span>
                          {monthInfo.isCurrentMonth && m.daysRemaining > 0 && (
                            <div className="text-[11px] text-muted">
                              ≤ {m.remainingPerDay.toLocaleString("en-ZA")} km/day left
                            </div>
                          )}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {m.monthOver ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-status-error/30 bg-status-error/15 px-2.5 py-1 text-[11px] font-bold text-status-error">
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                          Fine Due (+{m.overByKm.toLocaleString("en-ZA")} km)
                        </span>
                      ) : m.status === "WARNING" ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-status-warning/30 bg-status-warning/15 px-2.5 py-1 text-[11px] font-semibold text-status-warning">
                          <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                          {m.usagePercent >= 85 ? "Near 8,000 km" : "High Pace"}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-status-success/25 bg-status-success/10 px-2.5 py-1 text-[11px] font-semibold text-status-success">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Within 8,000 km
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {v.lastUpdatedDate ? (
                        <span className="text-xs text-ink-secondary">
                          {formatDate(v.lastUpdatedDate)}
                        </span>
                      ) : (
                        <span className="text-xs text-muted">No entries</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
          {rows.length > 0 && (
            <TableFooter>
              <TableRow className="hover:bg-transparent bg-surface-elevated/70 border-t-2 border-border-subtle">
                <TableCell colSpan={3} className="font-bold text-ink">
                  Fleet Average ({rows.length} active {rows.length === 1 ? "car" : "cars"})
                </TableCell>
                <TableCell className="font-mono-figures text-xs font-bold text-ink">
                  {summary.fleetAvgMonthKm.toLocaleString("en-ZA")} km avg / 8,000 km (
                  {summary.fleetAvgUsagePercent}%)
                </TableCell>
                <TableCell className="text-right font-mono-figures text-xs font-semibold text-ink-secondary">
                  Total: {summary.fleetTotalMonthKm.toLocaleString("en-ZA")} km
                </TableCell>
                <TableCell className="text-right font-mono-figures text-xs font-bold">
                  {summary.totalOverLimitKm > 0 ? (
                    <span className="text-status-error">
                      +{summary.totalOverLimitKm.toLocaleString("en-ZA")} km excess
                    </span>
                  ) : (
                    <span className="text-status-success">0 km excess</span>
                  )}
                </TableCell>
                <TableCell colSpan={2} className="text-xs text-muted">
                  {summary.overLimitCount > 0
                    ? `${summary.overLimitCount} driver fine${summary.overLimitCount === 1 ? "" : "s"} applicable`
                    : "All cars within 8,000 km monthly allowance"}
                </TableCell>
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </div>
    </section>
  );
}
