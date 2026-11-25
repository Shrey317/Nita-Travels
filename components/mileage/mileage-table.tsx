"use client";

import { useRouter } from "next/navigation";
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "@/components/ui/table";
import { PhotoThumbnails } from "@/components/shared/photo-thumbnails";
import { DeleteConfirmDialog } from "@/components/shared/delete-confirm-dialog";
import { EditMileageDialog } from "@/components/mileage/edit-mileage-dialog";
import { formatDate, formatKm } from "@/lib/format";
import type { RecordAttribution } from "@/lib/audit";
import type { MileageEntry } from "@prisma/client";

type MileageRow = MileageEntry & { vehicle: { registration: string } };

/** SRS 15.8: Within reading allowance (green) or ⚠ OVER LIMIT BY X km (red, bold). */
export function MileageTable({
  entries,
  isAdmin = true,
  attributions = {},
}: {
  entries: MileageRow[];
  isAdmin?: boolean;
  attributions?: Record<string, RecordAttribution>;
}) {
  const router = useRouter();

  async function handleDelete(id: string) {
    const res = await fetch(`/api/mileage/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error ?? "Couldn't delete this entry.");
    }
    if (res.status !== 202) window.dispatchEvent(new Event("fleet-data-changed"));
    router.refresh();
    return res.status === 202;
  }

  if (entries.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border-subtle bg-card p-8 text-center text-sm text-ink-secondary">
        No mileage entries match these filters.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border-subtle bg-card overflow-x-auto shadow-card-elevated">
      <p className="p-4 text-sm text-muted">Allowances below apply to each reading. Weekly compliance combines all readings in a Monday–Sunday week; see the weekly alerts and analytics.</p>
      <Table className="min-w-[1100px] [&_td]:whitespace-nowrap">
        <TableHeader>
          <TableRow className="hover:bg-transparent bg-surface-elevated/50">
            <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">Date</TableHead>
            <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">Vehicle</TableHead>
            <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">Reg</TableHead>
            <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">Previous KM</TableHead>
            <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">Current KM</TableHead>
            <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">Distance</TableHead>
            <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">Week</TableHead>
            <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">Reading allowance</TableHead>
            <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">Rem</TableHead>
            <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">Allowance used</TableHead>
            <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">Reading status</TableHead>
            <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">Logged By</TableHead>
            {(
              <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">Actions</TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody className="divide-y divide-border-subtle">
          {entries.map((e) => (
            <TableRow key={e.id} id={`mileage-${e.id}`} className="hover:bg-surface-elevated/50 transition-colors scroll-mt-24 target:bg-primary/10">
              <TableCell className="whitespace-nowrap text-ink-secondary">{formatDate(e.date)}</TableCell>
              <TableCell className="font-bold text-ink">{e.vehicleId}</TableCell>
              <TableCell className="text-ink-secondary">{e.vehicle.registration}</TableCell>
              <TableCell className="text-right font-mono-figures text-sm text-ink-secondary">{formatKm(e.previousMileageKm)}</TableCell>
              <TableCell className="text-right font-mono-figures text-sm text-ink">{formatKm(e.currentMileageKm)}</TableCell>
              <TableCell className="text-right font-mono-figures text-sm text-ink">{formatKm(e.distanceDrivenKm)}</TableCell>
              <TableCell className="whitespace-nowrap text-sm text-muted">
                W{e.isoWeek}-{e.isoYear}
              </TableCell>
              <TableCell className="text-right font-mono-figures text-sm text-ink-secondary">{formatKm(e.weeklyLimitKm)}</TableCell>
              <TableCell className="text-right font-mono-figures text-sm">
                {e.overLimitByKm !== null ? (
                  <span className="text-status-error font-semibold">- {formatKm(e.overLimitByKm)}</span>
                ) : (
                  <span className="text-status-success">{formatKm(e.weeklyLimitKm - e.distanceDrivenKm)}</span>
                )}
              </TableCell>
              <TableCell className="text-right font-mono-figures text-sm">
                <span className={e.distanceDrivenKm > e.weeklyLimitKm ? "text-status-error font-semibold" : "text-ink-secondary"}>
                  {Math.round((e.distanceDrivenKm / e.weeklyLimitKm) * 100)}%
                </span>
              </TableCell>
              <TableCell>
                {e.overLimitByKm !== null ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-status-error/10 border border-status-error/20 px-2 py-0.5 text-[11px] font-semibold text-status-error">⚠ OVER BY {e.overLimitByKm.toLocaleString()} km</span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-status-success/10 border border-status-success/20 px-2 py-0.5 text-[11px] font-semibold text-status-success">✅ Within Limit</span>
                )}
                <PhotoThumbnails urls={e.photoUrls} label={`Odometer photo for ${e.vehicle.registration} on ${formatDate(e.date)}`} />
              </TableCell>
              <TableCell className="whitespace-nowrap text-xs text-muted">
                {attributions[e.id] ? (
                  <div className="flex flex-col">
                    <span className="font-medium text-ink-secondary">{attributions[e.id]!.createdBy}</span>
                    {attributions[e.id]!.updatedBy && (
                      <span className="text-[10px] text-muted">Edited by {attributions[e.id]!.updatedBy}</span>
                    )}
                  </div>
                ) : (
                  <span>System / Admin</span>
                )}
              </TableCell>
              {(
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <EditMileageDialog
                      entryId={e.id}
                      vehicleId={e.vehicleId}
                      currentMileageKm={e.currentMileageKm}
                      previousMileageKm={e.previousMileageKm}
                      onSaved={() => router.refresh()}
                    />
                    <DeleteConfirmDialog requiresApproval={!isAdmin}
                      title="Delete this mileage entry?"
                      description={`This permanently removes the ${formatDate(e.date)} entry for ${e.vehicleId}. This can't be undone.`}
                      onDelete={() => handleDelete(e.id)}
                      successMessage="Mileage entry deleted"
                      triggerLabel="Delete mileage entry"
                    />
                  </div>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
