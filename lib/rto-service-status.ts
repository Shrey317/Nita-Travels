import {
  deriveServiceStatus,
  SERVICE_STATUS_SORT_ORDER,
  type ServiceStatus,
} from "@/lib/service";

export const DEFAULT_RTO_SERVICE_INTERVAL_KM = 15_000;

export interface RtoServiceRecordInput {
  id: string;
  date: Date;
  odometerKm: number;
  intervalKm: number;
  workshop: string;
  description: string;
  cost: number | string | { toString(): string };
  status: "PLANNED" | "COMPLETED" | "CANCELLED";
  plannedDate: Date | null;
  targetMileageKm: number | null;
}

export interface RtoVehicleServiceInput {
  vehicleId: string;
  registration: string;
  make: string;
  model: string;
  modelYear: number | null;
  handlerName: string | null;
  currentMileageKm: number;
  serviceIntervalKm: number;
  agreementId: string | null;
  agreementNumber: string | null;
  agreementStatus: string | null;
  driverName: string | null;
  services: RtoServiceRecordInput[];
}

export interface RtoPlannedServiceInfo {
  id: string;
  plannedDate: Date;
  targetMileageKm: number | null;
  workshop: string;
  description: string;
}

export interface RtoVehicleServiceRow {
  vehicleId: string;
  registration: string;
  make: string;
  model: string;
  modelYear: number | null;
  handlerName: string | null;
  currentMileageKm: number;
  agreementId: string | null;
  agreementNumber: string | null;
  agreementStatus: string | null;
  driverName: string | null;
  lastServiceDate: Date | null;
  lastServiceMileageKm: number | null;
  intervalKm: number;
  nextSvcKm: number | null;
  kmRemaining: number | null;
  status: ServiceStatus;
  plannedService: RtoPlannedServiceInfo | null;
  completedCount: number;
  totalServiceCost: number;
}

export interface RtoServiceOverviewSummary {
  totalCars: number;
  overdue: number;
  dueSoon: number;
  ok: number;
  needsData: number;
  plannedCount: number;
  totalServiceSpend: number;
}

function toNumber(value: number | string | { toString(): string }): number {
  const num = Number(typeof value === "number" ? value : value.toString());
  return Number.isFinite(num) ? num : 0;
}

/**
 * Pure derivation of a single Rent-to-Own car's service status from its completed and planned
 * RtoService records. Company pays 100% of scheduled servicing.
 */
export function computeRtoServiceRow(input: RtoVehicleServiceInput): RtoVehicleServiceRow {
  const completed = input.services
    .filter((s) => s.status === "COMPLETED")
    .sort((a, b) => +b.date - +a.date || b.odometerKm - a.odometerKm);

  const planned = input.services
    .filter((s) => s.status === "PLANNED")
    .sort((a, b) => +(a.plannedDate ?? a.date) - +(b.plannedDate ?? b.date));

  const latestCompleted = completed[0] ?? null;
  const intervalKm =
    latestCompleted?.intervalKm ??
    (input.serviceIntervalKm > 0 ? input.serviceIntervalKm : DEFAULT_RTO_SERVICE_INTERVAL_KM);

  const derived = deriveServiceStatus(
    latestCompleted ? latestCompleted.odometerKm : null,
    intervalKm,
    input.currentMileageKm
  );

  const nextPlanned = planned[0]
    ? {
        id: planned[0].id,
        plannedDate: planned[0].plannedDate ?? planned[0].date,
        targetMileageKm: planned[0].targetMileageKm,
        workshop: planned[0].workshop,
        description: planned[0].description,
      }
    : null;

  const totalServiceCost = completed.reduce((sum, s) => sum + toNumber(s.cost), 0);

  return {
    vehicleId: input.vehicleId,
    registration: input.registration,
    make: input.make,
    model: input.model,
    modelYear: input.modelYear,
    handlerName: input.handlerName,
    currentMileageKm: input.currentMileageKm,
    agreementId: input.agreementId,
    agreementNumber: input.agreementNumber,
    agreementStatus: input.agreementStatus,
    driverName: input.driverName,
    lastServiceDate: latestCompleted?.date ?? null,
    lastServiceMileageKm: latestCompleted?.odometerKm ?? null,
    intervalKm,
    nextSvcKm: derived.nextSvcKm,
    kmRemaining: derived.kmRemaining,
    status: derived.status,
    plannedService: nextPlanned,
    completedCount: completed.length,
    totalServiceCost: Math.round(totalServiceCost * 100) / 100,
  };
}

/**
 * Sorts RTO vehicle service rows by urgency (OVERDUE -> DUE_SOON -> OK -> NEEDS_DATA),
 * then by lowest km remaining, and builds fleet-wide KPI totals.
 */
export function buildRtoServiceOverview(inputs: RtoVehicleServiceInput[]): {
  rows: RtoVehicleServiceRow[];
  summary: RtoServiceOverviewSummary;
} {
  const rows = inputs.map(computeRtoServiceRow).sort((a, b) => {
    const statusDiff = SERVICE_STATUS_SORT_ORDER[a.status] - SERVICE_STATUS_SORT_ORDER[b.status];
    if (statusDiff !== 0) return statusDiff;
    const aRem = a.kmRemaining ?? Number.POSITIVE_INFINITY;
    const bRem = b.kmRemaining ?? Number.POSITIVE_INFINITY;
    if (aRem !== bRem) return aRem - bRem;
    return a.vehicleId.localeCompare(b.vehicleId);
  });

  const summary: RtoServiceOverviewSummary = {
    totalCars: rows.length,
    overdue: rows.filter((r) => r.status === "OVERDUE").length,
    dueSoon: rows.filter((r) => r.status === "DUE_SOON").length,
    ok: rows.filter((r) => r.status === "OK").length,
    needsData: rows.filter((r) => r.status === "NEEDS_DATA").length,
    plannedCount: rows.filter((r) => r.plannedService !== null).length,
    totalServiceSpend: Math.round(rows.reduce((sum, r) => sum + r.totalServiceCost, 0) * 100) / 100,
  };

  return { rows, summary };
}
