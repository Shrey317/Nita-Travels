import { normalRentalVehicles } from '@/lib/db/module-scope';
import { parsePageListQuery } from "@/lib/query-filters";
export const dynamic = "force-dynamic";
import Link from "next/link";

import { getNotes } from "@/lib/db/notes";
import { getRecordAttributions } from "@/lib/audit";
import { prisma } from "@/lib/db/client";
import { isAdminSession } from "@/lib/api-response";
import { NoteForm } from "@/components/notes/note-form";
import { NotesTable } from "@/components/notes/notes-table";
import { VehicleDateFilters } from "@/components/shared/vehicle-date-filters";
import { Pagination } from "@/components/shared/pagination";
import { vehicleIdOptions } from "@/components/shared/vehicle-options";
import { PageHeader } from "@/components/shared/page-header";
import { DEFAULT_PAGE_SIZE, FLEET_WIDE_VEHICLE_ID, NO_VEHICLE_FILTER_VALUE } from "@/lib/constants";

interface NotesPageProps {
  searchParams: Promise<{ noteId?: string; vehicleId?: string | string[]; dateFrom?: string; dateTo?: string; page?: string }>;
}

export default async function NotesPage(props: NotesPageProps) {
  const searchParams = await props.searchParams;
  const { filters, error: filterError } = parsePageListQuery(searchParams);
  const vehicleIdFilter = filters.vehicleId ?? [];
  const page = filters.page;

  const [isAdmin, vehicles, result] = await Promise.all([
    isAdminSession(),
    prisma.vehicle.findMany({ where: { active: true, deletedAt: null, ...normalRentalVehicles }, select: { id: true, registration: true }, orderBy: { id: "asc" } }),
    getNotes({
      noteId: searchParams.noteId,
      vehicleId: vehicleIdFilter.length ? vehicleIdFilter : undefined,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      page,
      limit: DEFAULT_PAGE_SIZE,
    }),
  ]);

  const attributions = await getRecordAttributions(
    "NOTE",
    result.items.map((n) => n.id)
  );

  const filterVehicleOptions = [
    ...vehicleIdOptions(vehicles),
    { value: FLEET_WIDE_VEHICLE_ID, label: "All Vehicles / Fleet-Wide" },
    { value: NO_VEHICLE_FILTER_VALUE, label: "No Specific Vehicle" },
  ];

  return (
    <div className="space-y-8">
      {filterError && <p role="alert" className="rounded-lg border border-status-error p-4 text-status-error">{filterError}</p>}
      <PageHeader title="Vehicle Notes" description="Driver changes, accidents, and general fleet news." />

      <div className="rounded-xl border border-border-subtle bg-card p-6 shadow-card-elevated">
        <NoteForm vehicles={vehicles} />
      </div>

      <section className="space-y-4">
        {searchParams.noteId && <p className="rounded-xl border border-border-subtle bg-card p-3 text-sm text-ink-secondary">Showing the selected note. <Link href="/notes" className="text-primary hover:underline">View all notes</Link></p>}
        <VehicleDateFilters vehicleOptions={filterVehicleOptions} idPrefix="notes" />
        <NotesTable notes={result.items} vehicles={vehicles} isAdmin={isAdmin} attributions={attributions} />
        <Pagination page={result.page} limit={result.limit} total={result.total} />
      </section>
    </div>
  );
}
