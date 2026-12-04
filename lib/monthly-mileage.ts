import { businessToday, addDays, isoWeekStart } from './date-ranges';

export const MONTHLY_MILEAGE_LIMIT = 8000;
export const WEEKLY_MILEAGE_WARNING = 2000;

export type MonthlyAllowanceStatus = 'ON_TRACK' | 'WARNING' | 'OVER_LIMIT';

export interface MonthlyMileageTotals {
  monthKm: number;
  weekKm: number;
  monthlyLimitKm: number;
  remainingKm: number;
  overByKm: number;
  monthOver: boolean;
  fineDue: boolean;
  weekOver: boolean;
  usagePercent: number;
  daysElapsed: number;
  daysInMonth: number;
  daysRemaining: number;
  averagePerDay: number;
  targetPerDay: number;
  remainingPerDay: number;
  projectedMonthKm: number;
  projectedOver: boolean;
  nextResetDate: Date;
  status: MonthlyAllowanceStatus;
}

export interface AllowanceMonthInfo {
  year: number;
  monthIndex: number; // 0-11
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. "December 2026"
  monthStart: Date;
  monthEndExclusive: Date;
  isCurrentMonth: boolean;
  daysInMonth: number;
  daysElapsed: number;
  daysRemaining: number;
  nextResetDate: Date;
  nextResetLabel: string;
}

const MONTH_FORMATTER = new Intl.DateTimeFormat('en-ZA', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('en-ZA', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

export function getAllowanceMonthInfo(
  monthParam?: string,
  today: Date = businessToday()
): AllowanceMonthInfo {
  const currentYear = today.getUTCFullYear();
  const currentMonthIndex = today.getUTCMonth();

  let year = currentYear;
  let monthIndex = currentMonthIndex;

  if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
    const [yStr, mStr] = monthParam.split('-');
    const parsedYear = Number(yStr);
    const parsedMonth = Number(mStr) - 1;
    const isValid =
      Number.isInteger(parsedYear) &&
      Number.isInteger(parsedMonth) &&
      parsedMonth >= 0 &&
      parsedMonth <= 11 &&
      (parsedYear < currentYear ||
        (parsedYear === currentYear && parsedMonth <= currentMonthIndex));
    if (isValid) {
      year = parsedYear;
      monthIndex = parsedMonth;
    }
  }

  const isCurrentMonth = year === currentYear && monthIndex === currentMonthIndex;
  const monthStart = new Date(Date.UTC(year, monthIndex, 1));
  const monthEndExclusive = new Date(Date.UTC(year, monthIndex + 1, 1));
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const daysElapsed = isCurrentMonth ? today.getUTCDate() : daysInMonth;
  const daysRemaining = Math.max(daysInMonth - daysElapsed, 0);
  const nextResetDate = monthEndExclusive;

  return {
    year,
    monthIndex,
    monthKey: `${year}-${String(monthIndex + 1).padStart(2, '0')}`,
    monthLabel: MONTH_FORMATTER.format(monthStart),
    monthStart,
    monthEndExclusive,
    isCurrentMonth,
    daysInMonth,
    daysElapsed,
    daysRemaining,
    nextResetDate,
    nextResetLabel: SHORT_DATE_FORMATTER.format(nextResetDate),
  };
}

export function getRecentAllowanceMonths(
  today: Date = businessToday(),
  count = 6
): { monthKey: string; label: string; isCurrent: boolean }[] {
  const result: { monthKey: string; label: string; isCurrent: boolean }[] = [];
  for (let offset = 0; offset < count; offset++) {
    const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - offset, 1));
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    const label = MONTH_FORMATTER.format(date);
    result.push({
      monthKey: key,
      label: offset === 0 ? `${label} (Current)` : label,
      isCurrent: offset === 0,
    });
  }
  return result;
}

/**
 * Computes calendar-month mileage compliance against the 8,000 km monthly allowance.
 * Resets automatically on the 1st of every calendar month by scoping strictly to [monthStart, monthEndExclusive).
 */
export function mileageTotals(
  readings: { date: Date; distanceKm: number }[],
  today: Date = businessToday(),
  monthParam?: string
): MonthlyMileageTotals {
  const info = getAllowanceMonthInfo(monthParam, today);
  const cutoffEnd = info.isCurrentMonth
    ? new Date(Math.min(+addDays(today, 1), +info.monthEndExclusive))
    : info.monthEndExclusive;

  const monthKm = readings
    .filter((r) => r.date >= info.monthStart && r.date < cutoffEnd)
    .reduce((n, r) => n + r.distanceKm, 0);

  const weekStart = isoWeekStart(today);
  const todayEnd = addDays(today, 1);
  const weekKm = info.isCurrentMonth
    ? readings
        .filter((r) => r.date >= weekStart && r.date < todayEnd)
        .reduce((n, r) => n + r.distanceKm, 0)
    : 0;

  const remainingKm = Math.max(MONTHLY_MILEAGE_LIMIT - monthKm, 0);
  const overByKm = Math.max(monthKm - MONTHLY_MILEAGE_LIMIT, 0);
  const monthOver = monthKm > MONTHLY_MILEAGE_LIMIT;
  const weekOver = weekKm > WEEKLY_MILEAGE_WARNING;
  const usagePercent = Math.round((monthKm / MONTHLY_MILEAGE_LIMIT) * 100);
  const safeDaysElapsed = Math.max(info.daysElapsed, 1);
  const averagePerDay = Math.round(monthKm / safeDaysElapsed);
  const targetPerDay = Math.round(MONTHLY_MILEAGE_LIMIT / info.daysInMonth);
  const remainingPerDay =
    info.daysRemaining > 0 ? Math.round(remainingKm / info.daysRemaining) : 0;
  const projectedMonthKm = info.isCurrentMonth
    ? Math.round((monthKm / safeDaysElapsed) * info.daysInMonth)
    : monthKm;
  const projectedOver =
    info.isCurrentMonth && monthKm > 0 && projectedMonthKm > MONTHLY_MILEAGE_LIMIT;

  let status: MonthlyAllowanceStatus = 'ON_TRACK';
  if (monthOver) {
    status = 'OVER_LIMIT';
  } else if (
    monthKm >= Math.round(MONTHLY_MILEAGE_LIMIT * 0.85) ||
    (projectedOver && info.daysElapsed >= 4)
  ) {
    status = 'WARNING';
  }

  return {
    monthKm,
    weekKm,
    monthlyLimitKm: MONTHLY_MILEAGE_LIMIT,
    remainingKm,
    overByKm,
    monthOver,
    fineDue: monthOver,
    weekOver,
    usagePercent,
    daysElapsed: info.daysElapsed,
    daysInMonth: info.daysInMonth,
    daysRemaining: info.daysRemaining,
    averagePerDay,
    targetPerDay,
    remainingPerDay,
    projectedMonthKm,
    projectedOver,
    nextResetDate: info.nextResetDate,
    status,
  };
}

export interface FleetMonthlyMileageVehicleRow {
  id: string;
  registration: string;
  make: string;
  model: string;
  currentMileageKm: number;
  lastUpdatedDate: Date | null;
  monthly: MonthlyMileageTotals;
}

export interface FleetMonthlyAllowanceSummary {
  monthInfo: AllowanceMonthInfo;
  availableMonths: { monthKey: string; label: string; isCurrent: boolean }[];
  rows: FleetMonthlyMileageVehicleRow[];
  fleetAvgMonthKm: number;
  fleetTotalMonthKm: number;
  fleetAvgUsagePercent: number;
  overLimitCount: number;
  totalOverLimitKm: number;
  warningCount: number;
  onTrackCount: number;
}

export function buildMonthlyFleetAllowance(
  vehicles: {
    id: string;
    registration: string;
    make: string;
    model: string;
    currentMileageKm: number;
    lastUpdatedDate: Date | null;
  }[],
  readings: { vehicleId: string; date: Date; distanceKm: number }[],
  monthParam?: string,
  today: Date = businessToday()
): FleetMonthlyAllowanceSummary {
  const monthInfo = getAllowanceMonthInfo(monthParam, today);
  const availableMonths = getRecentAllowanceMonths(today, 6);

  const byVehicle = new Map<string, { date: Date; distanceKm: number }[]>();
  for (const r of readings) {
    const list = byVehicle.get(r.vehicleId);
    if (list) list.push({ date: r.date, distanceKm: r.distanceKm });
    else byVehicle.set(r.vehicleId, [{ date: r.date, distanceKm: r.distanceKm }]);
  }

  const rows: FleetMonthlyMileageVehicleRow[] = vehicles.map((v) => ({
    ...v,
    monthly: mileageTotals(byVehicle.get(v.id) ?? [], today, monthInfo.monthKey),
  }));

  const fleetTotalMonthKm = rows.reduce((sum, r) => sum + r.monthly.monthKm, 0);
  const fleetAvgMonthKm = rows.length > 0 ? Math.round(fleetTotalMonthKm / rows.length) : 0;
  const fleetAvgUsagePercent = Math.round((fleetAvgMonthKm / MONTHLY_MILEAGE_LIMIT) * 100);
  const overLimitCount = rows.filter((r) => r.monthly.monthOver).length;
  const totalOverLimitKm = rows.reduce((sum, r) => sum + r.monthly.overByKm, 0);
  const warningCount = rows.filter((r) => r.monthly.status === 'WARNING').length;
  const onTrackCount = rows.filter((r) => r.monthly.status === 'ON_TRACK').length;

  return {
    monthInfo,
    availableMonths,
    rows,
    fleetAvgMonthKm,
    fleetTotalMonthKm,
    fleetAvgUsagePercent,
    overLimitCount,
    totalOverLimitKm,
    warningCount,
    onTrackCount,
  };
}
