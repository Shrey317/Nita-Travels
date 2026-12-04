import { verifyNewAttachments } from "@/lib/verify-attachments";
import { assertRentalDate } from './fleet-assignment';
/**
 * lib/db/mileage.ts
 *
 * All Prisma queries for mileage entries. The core rule (SRS 13.5) lives here: previousMileageKm
 * is never trusted from the client — it comes from the preceding chronological entry or
 * mileageAtPurchaseKm. Every mutation validates the complete chain under a vehicle row lock.
 */

import type { MileageEntry, Prisma } from "@prisma/client";
import { prisma, TRANSACTION_OPTIONS } from "@/lib/db/client";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { DEFAULT_PAGE_SIZE } from "@/lib/constants";
import { buildMileageEntry, WEEKLY_MILEAGE_LIMIT } from "@/lib/mileage";
import { deriveMileageChain } from "@/lib/mileage-chain";
import { positiveIntegerSchema, calendarDateSchema } from "@/lib/schemas/common.schema";
import { csvEscape } from "@/lib/csv";
import { formatDate } from "@/lib/format";
import { mileageEntrySchema, type MileageEntryInput } from "@/lib/schemas/mileage.schema";
import { normalRentalVehicles } from "@/lib/db/module-scope";
import {
  buildMonthlyFleetAllowance,
  getAllowanceMonthInfo,
  type FleetMonthlyAllowanceSummary,
} from "@/lib/monthly-mileage";
import { addDays, businessToday, isoWeekStart } from "@/lib/date-ranges";

export interface MileageFilters {
  vehicleId?: string[];
  dateFrom?: Date;
  dateTo?: Date;
  page?: number;
  limit?: number;
}

export interface MileageListResult {
  items: (MileageEntry & { vehicle: { registration: string } })[];
  total: number;
  page: number;
  limit: number;
}

export async function getMileageEntries(filters: MileageFilters = {}): Promise<MileageListResult> {
  const { vehicleId, dateFrom, dateTo, page = 1, limit = DEFAULT_PAGE_SIZE } = filters;
  const where: Prisma.MileageEntryWhereInput = {
    ...(vehicleId && vehicleId.length > 0 ? { vehicleId: { in: vehicleId } } : {}),
    ...(dateFrom || dateTo
      ? { date: { ...(dateFrom ? { gte: dateFrom } : {}), ...(dateTo ? { lte: dateTo } : {}) } }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.mileageEntry.findMany({
      where,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
      include: { vehicle: { select: { registration: true } } },
    }),
    prisma.mileageEntry.count({ where }),
  ]);

  return { items, total, page, limit };
}

/** Preview the preceding reading as of the entry date, falling back to purchase mileage. */
export async function getPreviousMileage(vehicleId: string, readingDate?: Date): Promise<number> {
  const [latestEntry, vehicle] = await Promise.all([
    prisma.mileageEntry.findFirst({
      where: { vehicleId, ...(readingDate ? { date: { lte: readingDate } } : {}) },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      select: { currentMileageKm: true },
    }),
    prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { mileageAtPurchaseKm: true } }),
  ]);
  if (!vehicle) throw new NotFoundError(`Vehicle ${vehicleId} not found`);
  
  // INTENDED RULE: Vehicle.mileageAtPurchaseKm is the fallback anchor when no earlier mileage record exists.
  return latestEntry?.currentMileageKm ?? vehicle.mileageAtPurchaseKm;
}

export async function createMileageEntry(input: MileageEntryInput): Promise<MileageEntry> {
  const data = mileageEntrySchema.parse(input);
  await verifyNewAttachments(data.photoUrls);
  return prisma.$transaction(async (tx) => {
    const vehicle = await lockMileageVehicle(tx, data.vehicleId);
    if (!vehicle.active || vehicle.deletedAt) {
      throw new ValidationError("Cannot add mileage entries to a deactivated or deleted vehicle", "vehicleId");
    }
    await assertRentalDate(tx, data.vehicleId, data.date);
    const previousMileageKm = vehicle.mileageAtPurchaseKm;
    const derived = buildMileageEntry(data.date, data.currentMileageKm, previousMileageKm);
    const created = await tx.mileageEntry.create({
      data: {
        date: data.date,
        vehicleId: data.vehicleId,
        previousMileageKm,
        currentMileageKm: data.currentMileageKm,
        distanceDrivenKm: derived.distanceDrivenKm,
        isoWeek: derived.isoWeek,
        isoYear: derived.isoYear,
        weeklyLimitKm: WEEKLY_MILEAGE_LIMIT,
        overLimitByKm: derived.overLimitByKm,
        photoUrls: data.photoUrls,
      },
    });

    await recalculateMileageChain(tx, data.vehicleId, created.id);
    return tx.mileageEntry.findUniqueOrThrow({ where: { id: created.id } });
  }, TRANSACTION_OPTIONS);
}

/** Serialize mileage mutations for one vehicle, including reads used to validate neighbors. */
async function lockMileageVehicle(tx: Prisma.TransactionClient, vehicleId: string) {
  await tx.$queryRaw`SELECT "id" FROM "Vehicle" WHERE "id" = ${vehicleId} FOR UPDATE`;
  const vehicle = await tx.vehicle.findUnique({ where: { id: vehicleId } });
  if (!vehicle) throw new NotFoundError(`Vehicle ${vehicleId} not found`);
  return vehicle;
}

/** Validate the entire history before persisting any chain corrections; throws roll back the write. */
export async function recalculateMileageChain(tx: Prisma.TransactionClient, vehicleId: string, changedId?: string, minimumCurrentMileage = 0): Promise<void> {
  const entries = await tx.mileageEntry.findMany({
    where: { vehicleId },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }, { id: "asc" }]
  });

  if (entries.length > 0) {
    const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id: vehicleId }, select: { mileageAtPurchaseKm: true } });
    
    // Handover anchors preserve continuity without importing RTO distance into rental mileage.
    const transfers = await tx.vehicleTransfer.findMany({ where: { vehicleId }, orderBy: { effectiveAt: 'asc' } });
    const anchors = transfers.map(t => ({ id: `handover:${t.id}`, date: t.effectiveAt, createdAt: new Date(0), currentMileageKm: t.odometerKm, weeklyLimitKm: WEEKLY_MILEAGE_LIMIT }));
    const reconciled = deriveMileageChain([...entries, ...anchors], vehicle.mileageAtPurchaseKm, changedId).filter(e => !e.id.startsWith('handover:'));
    const originalById = new Map(entries.map((entry) => [entry.id, entry]));
    for (const entry of reconciled) {
      const original = originalById.get(entry.id);
      if (original?.previousMileageKm !== entry.previousMileageKm || original.distanceDrivenKm !== entry.distanceDrivenKm || original.overLimitByKm !== entry.overLimitByKm) {
        await tx.mileageEntry.update({
          where: { id: entry.id },
          data: {
            previousMileageKm: entry.previousMileageKm,
            distanceDrivenKm: entry.distanceDrivenKm,
            overLimitByKm: entry.overLimitByKm
          }
        });
      }
    }
  }

  // Finally, re-sync vehicle's currentMileageKm to the max of all MileageEntry and Transaction
  const [maxEntry, maxTx, vehicle, rtoMileage, handover, rtoService, meter] = await Promise.all([
    tx.mileageEntry.findFirst({ where: { vehicleId }, orderBy: { currentMileageKm: "desc" }, select: { currentMileageKm: true } }),
    tx.transaction.findFirst({ where: { vehicleId, mileageKm: { not: null }, deletedAt: null }, orderBy: { mileageKm: "desc" }, select: { mileageKm: true } }),
    tx.vehicle.findUniqueOrThrow({ where: { id: vehicleId } }),
    tx.rtoMileageEntry.aggregate({ where: { agreement: { vehicleId } }, _max: { odometerKm: true } }),
    tx.vehicleTransfer.aggregate({ where: { vehicleId }, _max: { odometerKm: true } }),
    tx.rtoService.aggregate({ where: { status: 'COMPLETED', agreement: { vehicleId } }, _max: { odometerKm: true } }),
    tx.vehicleOdometerEvent.aggregate({ where: { vehicleId }, _max: { lifetimeKm: true } })
  ]);
  const highestKm = Math.max(
    minimumCurrentMileage,
    rtoMileage._max.odometerKm ?? 0,
    handover._max.odometerKm ?? 0,
    rtoService._max.odometerKm ?? 0,
    meter._max.lifetimeKm ?? 0,
    maxEntry?.currentMileageKm ?? 0,
    maxTx?.mileageKm ?? 0,
    vehicle.mileageAtPurchaseKm // Absolute floor
  );
  if (highestKm !== vehicle.currentMileageKm) {
    await tx.vehicle.update({ where: { id: vehicleId }, data: { currentMileageKm: highestKm } });
  }
}

export interface UpdateMileageInput {
  currentMileageKm: number;
  date?: Date | string;
}

export async function updateMileageEntry(id: string, input: UpdateMileageInput, client?: Prisma.TransactionClient): Promise<MileageEntry> {
  const execute = async (tx: Prisma.TransactionClient) => {
  const existing = await tx.mileageEntry.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError(`Mileage entry ${id} not found`);

  const newCurrentKm = positiveIntegerSchema.parse(input.currentMileageKm);

    await lockMileageVehicle(tx, existing.vehicleId);
    const date = input.date === undefined ? existing.date : calendarDateSchema.parse(input.date);
    await assertRentalDate(tx, existing.vehicleId, date);
    const derived = buildMileageEntry(date, newCurrentKm, 0);
    await tx.mileageEntry.update({
      where: { id },
      data: {
        currentMileageKm: newCurrentKm,
        date, isoWeek: derived.isoWeek, isoYear: derived.isoYear,
      },
    });

    await recalculateMileageChain(tx, existing.vehicleId, id);
    return tx.mileageEntry.findUniqueOrThrow({ where: { id } });
  };
  return client ? execute(client) : prisma.$transaction(execute, TRANSACTION_OPTIONS);
}

export async function deleteMileageEntry(id: string, client?: Prisma.TransactionClient): Promise<void> {
  const execute = async (tx: Prisma.TransactionClient) => {
  const existing = await tx.mileageEntry.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError(`Mileage entry ${id} not found`);
  
    await lockMileageVehicle(tx, existing.vehicleId);
    await tx.mileageEntry.delete({ where: { id } });
    await recalculateMileageChain(tx, existing.vehicleId, id);
  };
  await (client ? execute(client) : prisma.$transaction(execute, TRANSACTION_OPTIONS));
}

const CSV_HEADER = ["Date", "Vehicle", "Previous Mileage", "Current Mileage", "Distance Driven", "Over Limit By", "Week", "Year"] as const;

export async function exportMileageToCsv(filters: Omit<MileageFilters, "page" | "limit"> = {}): Promise<string> {
  const { vehicleId, dateFrom, dateTo } = filters;
  const where: Prisma.MileageEntryWhereInput = {
    ...(vehicleId && vehicleId.length > 0 ? { vehicleId: { in: vehicleId } } : {}),
    ...(dateFrom || dateTo
      ? { date: { ...(dateFrom ? { gte: dateFrom } : {}), ...(dateTo ? { lte: dateTo } : {}) } }
      : {}),
  };

  const rows = await prisma.mileageEntry.findMany({ where, orderBy: [{ date: "desc" }, { id: "asc" }] });

  const lines = [CSV_HEADER.join(",")];
  for (const row of rows) {
    lines.push(
      [
        formatDate(row.date),
        row.vehicleId,
        row.previousMileageKm.toString(),
        row.currentMileageKm.toString(),
        row.distanceDrivenKm.toString(),
        row.overLimitByKm ? row.overLimitByKm.toString() : "",
        row.isoWeek.toString(),
        row.isoYear.toString(),
      ]
        .map((v) => csvEscape(String(v)))
        .join(",")
    );
  }
  return lines.join("\n");
}

/**
 * Fetches active Normal Rental vehicles and computes their calendar-month 8,000 km allowance,
 * daily pace, remaining distance, and driver fine status. Automatically resets on the 1st of
 * every calendar month.
 */
export async function getActiveFleetMonthlyMileage(
  monthParam?: string,
  vehicleIdsFilter?: string[]
): Promise<FleetMonthlyAllowanceSummary> {
  const today = businessToday();
  const monthInfo = getAllowanceMonthInfo(monthParam, today);

  const vehicles = await prisma.vehicle.findMany({
    where: {
      active: true,
      deletedAt: null,
      ...normalRentalVehicles,
      ...(vehicleIdsFilter && vehicleIdsFilter.length > 0 ? { id: { in: vehicleIdsFilter } } : {}),
    },
    select: {
      id: true,
      registration: true,
      make: true,
      model: true,
      currentMileageKm: true,
      mileageEntries: { orderBy: { date: "desc" }, take: 1, select: { date: true } },
    },
    orderBy: { id: "asc" },
  });

  const since = monthInfo.isCurrentMonth
    ? new Date(Math.min(+monthInfo.monthStart, +isoWeekStart(today)))
    : monthInfo.monthStart;
  const until = monthInfo.isCurrentMonth ? addDays(today, 1) : monthInfo.monthEndExclusive;

  const entries =
    vehicles.length > 0
      ? await prisma.mileageEntry.findMany({
          where: {
            vehicleId: { in: vehicles.map((v) => v.id) },
            date: { gte: since, lt: until },
          },
          select: { vehicleId: true, date: true, distanceDrivenKm: true },
        })
      : [];

  return buildMonthlyFleetAllowance(
    vehicles.map((v) => ({
      id: v.id,
      registration: v.registration,
      make: v.make,
      model: v.model,
      currentMileageKm: v.currentMileageKm,
      lastUpdatedDate: v.mileageEntries[0]?.date ?? null,
    })),
    entries.map((e) => ({
      vehicleId: e.vehicleId,
      date: e.date,
      distanceKm: e.distanceDrivenKm,
    })),
    monthInfo.monthKey,
    today
  );
}
