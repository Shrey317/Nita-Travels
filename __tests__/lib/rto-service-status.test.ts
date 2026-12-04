import { describe, expect, it } from "vitest";
import {
  buildRtoServiceOverview,
  computeRtoServiceRow,
  type RtoVehicleServiceInput,
} from "@/lib/rto-service-status";

function makeInput(overrides: Partial<RtoVehicleServiceInput> = {}): RtoVehicleServiceInput {
  return {
    vehicleId: "RT01",
    registration: "CA 100-001",
    make: "Suzuki",
    model: "S-Presso",
    modelYear: 2025,
    handlerName: "Manager A",
    currentMileageKm: 20_000,
    serviceIntervalKm: 15_000,
    agreementId: "agr-1",
    agreementNumber: "RTO-001",
    agreementStatus: "ACTIVE",
    driverName: "Driver One",
    services: [],
    ...overrides,
  };
}

describe("Rent-to-Own service status derivation", () => {
  it("classifies vehicles with no completed service as NEEDS_DATA even when a planned booking exists", () => {
    const row = computeRtoServiceRow(
      makeInput({
        services: [
          {
            id: "plan-1",
            date: new Date("2026-12-10"),
            odometerKm: 25_000,
            intervalKm: 15_000,
            workshop: "AutoFix",
            description: "First scheduled service",
            cost: "0",
            status: "PLANNED",
            plannedDate: new Date("2026-12-10"),
            targetMileageKm: 25_000,
          },
        ],
      })
    );

    expect(row.status).toBe("NEEDS_DATA");
    expect(row.nextSvcKm).toBeNull();
    expect(row.kmRemaining).toBeNull();
    expect(row.completedCount).toBe(0);
    expect(row.totalServiceCost).toBe(0);
    expect(row.plannedService?.workshop).toBe("AutoFix");
  });

  it("computes overdue, due soon, and OK statuses and sorts by urgency", () => {
    const { rows, summary } = buildRtoServiceOverview([
      makeInput({
        vehicleId: "RT03",
        currentMileageKm: 30_000,
        services: [
          {
            id: "svc-ok",
            date: new Date("2026-10-01"),
            odometerKm: 25_000,
            intervalKm: 15_000,
            workshop: "Dealer",
            description: "Major service",
            cost: "2400.50",
            status: "COMPLETED",
            plannedDate: null,
            targetMileageKm: null,
          },
        ],
      }),
      makeInput({
        vehicleId: "RT01",
        currentMileageKm: 46_200,
        services: [
          {
            id: "svc-overdue",
            date: new Date("2026-08-01"),
            odometerKm: 30_000,
            intervalKm: 15_000,
            workshop: "Workshop A",
            description: "30k service",
            cost: "1800.00",
            status: "COMPLETED",
            plannedDate: null,
            targetMileageKm: null,
          },
        ],
      }),
      makeInput({
        vehicleId: "RT02",
        currentMileageKm: 43_500,
        services: [
          {
            id: "svc-soon",
            date: new Date("2026-09-01"),
            odometerKm: 30_000,
            intervalKm: 15_000,
            workshop: "Workshop B",
            description: "30k service",
            cost: "1500.00",
            status: "COMPLETED",
            plannedDate: null,
            targetMileageKm: null,
          },
        ],
      }),
      makeInput({ vehicleId: "RT04", currentMileageKm: 5_000, services: [] }),
    ]);

    expect(rows.map((r) => [r.vehicleId, r.status, r.kmRemaining])).toEqual([
      ["RT01", "OVERDUE", -1200],
      ["RT02", "DUE_SOON", 1500],
      ["RT03", "OK", 10000],
      ["RT04", "NEEDS_DATA", null],
    ]);

    expect(summary).toEqual({
      totalCars: 4,
      overdue: 1,
      dueSoon: 1,
      ok: 1,
      needsData: 1,
      plannedCount: 0,
      totalServiceSpend: 5700.5,
    });
  });
});
