import { describe, it, expect } from 'vitest';
import {
  MONTHLY_MILEAGE_LIMIT,
  buildMonthlyFleetAllowance,
  getAllowanceMonthInfo,
  getRecentAllowanceMonths,
  mileageTotals,
} from '@/lib/monthly-mileage';

describe('monthly 8,000 km mileage allowance & automatic monthly reset', () => {
  it('allows a high week to balance within the month and resets next month', () => {
    const rows = [
      { date: new Date('2026-11-08'), distanceKm: 2500 },
      { date: new Date('2026-11-15'), distanceKm: 1500 },
    ];
    expect(mileageTotals(rows, new Date('2026-11-08'))).toMatchObject({
      weekOver: true,
      monthOver: false,
      fineDue: false,
      monthKm: 2500,
    });
    expect(mileageTotals(rows, new Date('2026-11-15'))).toMatchObject({
      weekOver: false,
      monthOver: false,
      fineDue: false,
      monthKm: 4000,
      remainingKm: 4000,
      usagePercent: 50,
    });
    // On December 1, the 8,000 km limit resets cleanly to 0 km
    expect(mileageTotals(rows, new Date('2026-12-01'))).toMatchObject({
      monthKm: 0,
      monthOver: false,
      fineDue: false,
      remainingKm: MONTHLY_MILEAGE_LIMIT,
      overByKm: 0,
      status: 'ON_TRACK',
    });
  });

  it('flags driver fine due only above 8,000 km and excludes future readings', () => {
    const rows = [
      { date: new Date('2026-11-10'), distanceKm: 8000 },
      { date: new Date('2026-11-11'), distanceKm: 1 },
      { date: new Date('2026-12-01'), distanceKm: 1000 },
    ];
    expect(mileageTotals(rows, new Date('2026-11-10'))).toMatchObject({
      monthOver: false,
      fineDue: false,
      overByKm: 0,
      remainingKm: 0,
      status: 'WARNING',
    });
    expect(mileageTotals(rows, new Date('2026-11-11'))).toMatchObject({
      monthOver: true,
      fineDue: true,
      monthKm: 8001,
      remainingKm: 0,
      overByKm: 1,
      status: 'OVER_LIMIT',
    });
  });

  it('computes fleet monthly averages, excess fine counts, and supports reviewing completed prior months', () => {
    const today = new Date('2026-12-04T00:00:00Z');
    const vehicles = [
      {
        id: 'CR01',
        registration: 'CA 111-111',
        make: 'Toyota',
        model: 'Corolla',
        currentMileageKm: 120000,
        lastUpdatedDate: new Date('2026-12-03'),
      },
      {
        id: 'CR02',
        registration: 'CA 222-222',
        make: 'Suzuki',
        model: 'Swift',
        currentMileageKm: 85000,
        lastUpdatedDate: new Date('2026-11-30'),
      },
    ];
    const readings = [
      // November readings: CR01 exceeded 8,000 km by 650 km; CR02 stayed at 6,000 km
      { vehicleId: 'CR01', date: new Date('2026-11-15'), distanceKm: 4500 },
      { vehicleId: 'CR01', date: new Date('2026-11-29'), distanceKm: 4150 },
      { vehicleId: 'CR02', date: new Date('2026-11-25'), distanceKm: 6000 },
      // December reading after monthly reset
      { vehicleId: 'CR01', date: new Date('2026-12-03'), distanceKm: 500 },
    ];

    // Current month (December 2026) — freshly reset!
    const dec = buildMonthlyFleetAllowance(vehicles, readings, undefined, today);
    expect(dec.monthInfo.monthKey).toBe('2026-12');
    expect(dec.monthInfo.isCurrentMonth).toBe(true);
    expect(dec.fleetTotalMonthKm).toBe(500);
    expect(dec.fleetAvgMonthKm).toBe(250);
    expect(dec.overLimitCount).toBe(0);
    expect(dec.totalOverLimitKm).toBe(0);

    // Completed previous month (November 2026) — shows driver fine on CR01
    const nov = buildMonthlyFleetAllowance(vehicles, readings, '2026-11', today);
    expect(nov.monthInfo.monthKey).toBe('2026-11');
    expect(nov.monthInfo.isCurrentMonth).toBe(false);
    expect(nov.monthInfo.daysElapsed).toBe(30);
    expect(nov.fleetTotalMonthKm).toBe(14650);
    expect(nov.fleetAvgMonthKm).toBe(7325);
    expect(nov.overLimitCount).toBe(1);
    expect(nov.totalOverLimitKm).toBe(650);
    expect(nov.rows[0]?.monthly).toMatchObject({
      monthKm: 8650,
      overByKm: 650,
      fineDue: true,
      status: 'OVER_LIMIT',
    });
    expect(nov.rows[1]?.monthly).toMatchObject({
      monthKm: 6000,
      remainingKm: 2000,
      fineDue: false,
      status: 'ON_TRACK',
    });
  });

  it('rejects future or malformed allowance month parameters and lists recent months in order', () => {
    const today = new Date('2026-12-04T00:00:00Z');
    expect(getAllowanceMonthInfo('2027-01', today).monthKey).toBe('2026-12');
    expect(getAllowanceMonthInfo('invalid', today).monthKey).toBe('2026-12');
    const months = getRecentAllowanceMonths(today, 3);
    expect(months.map((m) => m.monthKey)).toEqual(['2026-12', '2026-11', '2026-10']);
    expect(months[0]?.isCurrent).toBe(true);
    expect(months[1]?.isCurrent).toBe(false);
  });
});
