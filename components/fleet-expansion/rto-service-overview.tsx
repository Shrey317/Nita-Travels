import Link from "next/link";
import { AlertCircle, CheckCircle, Clock, HelpCircle, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ActionForm } from "@/components/fleet-expansion/action-form";
import { DataTable, Metrics, day, zar } from "@/components/fleet-expansion/presentation";
import { badgeLabel, badgeVariant } from "@/lib/service";
import { formatKm } from "@/lib/format";
import type { RtoServiceOverviewSummary, RtoVehicleServiceRow } from "@/lib/rto-service-status";

interface RtoServiceOverviewProps {
  rows: RtoVehicleServiceRow[];
  summary: RtoServiceOverviewSummary;
  operationalAgreements: { id: string; number: string; vehicleId: string; driverName: string }[];
  plannedServices: {
    id: string;
    agreementId: string;
    vehicleId: string;
    plannedDate: Date | null;
    date: Date;
    description: string;
    targetMileageKm: number | null;
  }[];
  isAdmin: boolean;
}

export function RtoServiceOverview({
  rows,
  summary,
  operationalAgreements,
  plannedServices,
  isAdmin,
}: RtoServiceOverviewProps) {
  const agreementOptions = operationalAgreements.map((a) => ({
    value: a.id,
    label: `${a.vehicleId} · ${a.number} (${a.driverName})`,
  }));

  const statusTextColor: Record<RtoVehicleServiceRow["status"], string> = {
    OVERDUE: "text-status-error font-semibold",
    DUE_SOON: "text-status-warning font-semibold",
    OK: "text-status-success font-semibold",
    NEEDS_DATA: "text-muted",
  };

  return (
    <div className="space-y-6">
      <Metrics
        items={[
          ["Overdue for service", summary.overdue],
          ["Due soon (< 3,000 km)", summary.dueSoon],
          ["Up to date (OK)", summary.ok],
          ["Company service spend", zar(summary.totalServiceSpend)],
        ]}
      />

      <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm text-ink-secondary">
        <span className="font-semibold text-ink">Company-paid Rent-to-Own servicing:</span>{" "}
        Scheduled services on Rent-to-Own vehicles are paid 100% by Nita Travels and do not create a driver charge.
        Record completed services or schedule upcoming maintenance below.
      </div>

      {isAdmin && agreementOptions.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <ActionForm
            title="Record completed service"
            endpoint="/api/rent-to-own/services"
            description="Log a completed service for any active Rent-to-Own vehicle. Updates odometer if higher and resets the service countdown."
            fields={[
              { name: "agreementId", label: "Car / agreement", options: agreementOptions },
              { name: "date", label: "Service date", type: "date" },
              { name: "odometerKm", label: "Service odometer (km)", type: "number" },
              { name: "intervalKm", label: "Next service interval (km)", type: "number", value: 15000 },
              { name: "workshop", label: "Workshop" },
              { name: "description", label: "Work completed" },
              { name: "cost", label: "Company-paid cost (R)" },
            ]}
          />
          <ActionForm
            title="Plan scheduled service"
            endpoint="/api/rent-to-own/plan-service"
            description="Schedule an upcoming service reminder by target date and mileage without recording a cost until completion."
            fields={[
              { name: "agreementId", label: "Car / agreement", options: agreementOptions },
              { name: "date", label: "Planned service date", type: "date" },
              { name: "targetMileageKm", label: "Target service mileage (km)", type: "number" },
              { name: "intervalKm", label: "Service interval (km)", type: "number", value: 15000 },
              { name: "workshop", label: "Workshop" },
              { name: "description", label: "Planned work" },
            ]}
          />
        </div>
      )}

      {isAdmin && plannedServices.length > 0 && (
        <section className="rounded-xl border border-status-warning/30 bg-status-warning/5 p-4">
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
            <Clock className="h-4 w-4 text-status-warning" aria-hidden="true" />
            Upcoming planned services ({plannedServices.length})
          </h2>
          <p className="mt-1 text-xs text-muted">
            Open an agreement&apos;s Service tab to mark a planned service complete and enter its final odometer and company cost.
          </p>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {plannedServices.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-ink">
                    {p.vehicleId} · {p.description}
                  </p>
                  <p className="text-xs text-muted">
                    Planned {day(p.plannedDate ?? p.date)}
                    {p.targetMileageKm != null ? ` · Target ${formatKm(p.targetMileageKm)}` : ""}
                  </p>
                </div>
                <Link
                  href={`/rent-to-own/agreements/${p.agreementId}?tab=service`}
                  className="rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20"
                >
                  Complete service →
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-semibold text-ink">
              <Wrench className="h-5 w-5 text-primary" aria-hidden="true" />
              Rent-to-Own Fleet Service Status
            </h2>
            <p className="text-sm text-muted">
              Sorted by urgency: overdue vehicles first, followed by due soon, up to date, and cars needing a service baseline.
            </p>
          </div>
          <a
            href="/api/rent-to-own/export?type=service"
            download
            className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-elevated"
          >
            Export Service CSV
          </a>
        </div>

        <DataTable
          headers={[
            "Vehicle",
            "Driver & Agreement",
            "Last Service",
            "Last Svc KM",
            "Next Svc KM",
            "Current KM",
            "KM Remaining",
            "Planned",
            "Status",
            "Action",
          ]}
          empty="No active Rent-to-Own vehicles match this search."
          rows={rows.map((row) => [
            <div key={`veh-${row.vehicleId}`} className="min-w-0">
              <div className="font-bold text-ink">{row.vehicleId}</div>
              <div className="text-xs text-muted">
                {row.registration} · {row.make} {row.model}
              </div>
            </div>,
            row.agreementId ? (
              <Link
                key={`agr-${row.vehicleId}`}
                href={`/rent-to-own/agreements/${row.agreementId}?tab=service`}
                className="underline"
              >
                <span className="font-medium text-ink">{row.driverName ?? "Unassigned"}</span>
                <span className="block text-xs text-muted">{row.agreementNumber}</span>
              </Link>
            ) : (
              <span key={`no-agr-${row.vehicleId}`} className="text-xs text-muted">
                No active agreement
              </span>
            ),
            day(row.lastServiceDate),
            formatKm(row.lastServiceMileageKm),
            formatKm(row.nextSvcKm),
            formatKm(row.currentMileageKm),
            <span key={`rem-${row.vehicleId}`} className={`font-mono-figures ${statusTextColor[row.status]}`}>
              {row.kmRemaining === null
                ? "—"
                : row.kmRemaining < 0
                  ? `${Math.abs(row.kmRemaining).toLocaleString("en-ZA")} km overdue`
                  : `${row.kmRemaining.toLocaleString("en-ZA")} km left`}
            </span>,
            row.plannedService ? (
              <span key={`plan-${row.vehicleId}`} className="text-xs text-ink-secondary">
                {day(row.plannedService.plannedDate)}
                {row.plannedService.targetMileageKm != null
                  ? ` · ${formatKm(row.plannedService.targetMileageKm)}`
                  : ""}
              </span>
            ) : (
              "—"
            ),
            <Badge key={`badge-${row.vehicleId}`} variant={badgeVariant[row.status]}>
              {row.status === "OVERDUE" && <AlertCircle className="mr-1 h-3 w-3" aria-hidden="true" />}
              {row.status === "DUE_SOON" && <Clock className="mr-1 h-3 w-3" aria-hidden="true" />}
              {row.status === "OK" && <CheckCircle className="mr-1 h-3 w-3" aria-hidden="true" />}
              {row.status === "NEEDS_DATA" && <HelpCircle className="mr-1 h-3 w-3" aria-hidden="true" />}
              {badgeLabel[row.status]}
            </Badge>,
            row.agreementId ? (
              <Link
                key={`act-${row.vehicleId}`}
                href={`/rent-to-own/agreements/${row.agreementId}?tab=service`}
                className="text-xs font-semibold text-primary hover:underline whitespace-nowrap"
              >
                {isAdmin ? "Manage service →" : "View →"}
              </Link>
            ) : (
              <Link
                key={`setup-${row.vehicleId}`}
                href={`/rent-to-own/manage?vehicleId=${encodeURIComponent(row.vehicleId)}`}
                className="text-xs text-muted hover:underline whitespace-nowrap"
              >
                Set up →
              </Link>
            ),
          ])}
        />
      </section>
    </div>
  );
}
