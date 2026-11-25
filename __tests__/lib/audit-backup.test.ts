import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auditCreate: vi.fn(),
  auditFindMany: vi.fn(),
  auditCount: vi.fn(),
  auditFindFirst: vi.fn(),
  staffFindMany: vi.fn(),
  vehicleFindMany: vi.fn(),
  transactionFindMany: vi.fn(),
  mileageFindMany: vi.fn(),
  noteFindMany: vi.fn(),
  docFindMany: vi.fn(),
  workOrderFindMany: vi.fn(),
  rtoDriverFindMany: vi.fn(),
  rtoAgreementFindMany: vi.fn(),
  bankAgreementFindMany: vi.fn(),
  changeRequestFindMany: vi.fn(),
  sendEmail: vi.fn(),
}));

vi.mock("@/lib/db/client", () => ({
  prisma: {
    fleetAuditEvent: {
      create: mocks.auditCreate,
      findMany: mocks.auditFindMany,
      count: mocks.auditCount,
      findFirst: mocks.auditFindFirst,
    },
    staffAccount: { findMany: mocks.staffFindMany },
    vehicle: { findMany: mocks.vehicleFindMany },
    transaction: { findMany: mocks.transactionFindMany },
    mileageEntry: { findMany: mocks.mileageFindMany },
    vehicleNote: { findMany: mocks.noteFindMany },
    fleetDocument: { findMany: mocks.docFindMany },
    workOrder: { findMany: mocks.workOrderFindMany },
    rtoDriver: { findMany: mocks.rtoDriverFindMany },
    rtoAgreement: { findMany: mocks.rtoAgreementFindMany },
    bankFinanceAgreement: { findMany: mocks.bankAgreementFindMany },
    changeRequest: { findMany: mocks.changeRequestFindMany },
  },
}));

vi.mock("@/lib/gmail", () => ({
  sendAccountEmail: mocks.sendEmail,
}));

import {
  recordFleetAudit,
  getRecordAttributions,
  formatAuditDetailSummary,
  exportAuditTrailToCsv,
} from "@/lib/audit";
import { buildFleetBackupSnapshot, runAutomatedBackup } from "@/lib/backup";
import { GET as cronBackupGet } from "@/app/api/cron/backup/route";

describe("audit trail and attribution service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auditCreate.mockResolvedValue({ id: "audit-1" });
    mocks.staffFindMany.mockResolvedValue([
      { id: "staff-1", name: "Thabo M.", email: "thabo@nita.co.za" },
    ]);
  });

  it("records immutable audit events with actor metadata", async () => {
    await recordFleetAudit({
      scope: "TRANSACTION",
      recordId: "tx-100",
      action: "CREATED",
      actor: "staff-1",
      actorName: "Thabo M.",
      actorRole: "MANAGER",
      detail: {
        vehicleId: "CR01",
        category: "Fuel",
        expenseZarCents: 125_000,
        attachmentCount: 2,
      },
    });

    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: {
        scope: "TRANSACTION",
        recordId: "tx-100",
        action: "CREATED",
        actor: "staff-1",
        detail: {
          vehicleId: "CR01",
          category: "Fuel",
          expenseZarCents: 125_000,
          attachmentCount: 2,
          actorName: "Thabo M.",
          actorRole: "MANAGER",
        },
      },
    });
  });

  it("formats human-readable summaries including receipt attachment counts", () => {
    const summary = formatAuditDetailSummary("TRANSACTION", "CREATED", "tx-100", {
      vehicleId: "CR01",
      category: "Fuel",
      expenseZarCents: 125_000,
      attachmentCount: 2,
    });
    expect(summary).toContain("Logged Fuel");
    expect(summary).toContain("for CR01");
    expect(summary).toContain("2 receipt/files attached");
  });

  it("resolves created-by and edited-by attributions for table rows", async () => {
    mocks.auditFindMany.mockResolvedValue([
      {
        id: "ev-1",
        scope: "TRANSACTION",
        recordId: "tx-100",
        action: "CREATED",
        actor: "staff-1",
        detail: { actorRole: "MANAGER" },
        createdAt: new Date("2026-11-20T08:00:00Z"),
      },
      {
        id: "ev-2",
        scope: "TRANSACTION",
        recordId: "tx-100",
        action: "UPDATED",
        actor: "admin",
        detail: { actorRole: "ADMIN" },
        createdAt: new Date("2026-11-20T10:00:00Z"),
      },
    ]);

    const attributions = await getRecordAttributions("TRANSACTION", ["tx-100"]);
    expect(attributions["tx-100"]).toMatchObject({
      createdBy: "Thabo M.",
      createdByRole: "MANAGER",
      updatedBy: "Administrator",
    });
  });

  it("exports formula-safe audit trail CSV", async () => {
    mocks.auditFindMany.mockResolvedValue([
      {
        id: "ev-1",
        scope: "TRANSACTION",
        recordId: "tx-100",
        action: "CREATED",
        actor: "admin",
        detail: { vehicleId: "CR01", category: "Service", expenseZarCents: 250_000, mileageKm: 120_000 },
        createdAt: new Date("2026-11-20T08:00:00Z"),
      },
    ]);

    const csv = await exportAuditTrailToCsv({ scope: "TRANSACTION" });
    expect(csv).toContain("Timestamp (UTC),Date,Module / Scope,Action,Record ID,Actor Name,Actor Role,Summary");
    expect(csv).toContain("Transaction,CREATED,tx-100,Administrator,ADMIN");
  });
});

describe("automated scheduled backups and SHA-256 verification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.vehicleFindMany.mockResolvedValue([
      { id: "CR01", registration: "CA 123-456", active: true, deletedAt: null },
    ]);
    mocks.transactionFindMany.mockResolvedValue([
      {
        id: "tx-1",
        vehicleId: "CR01",
        category: "Fuel",
        incomeZarCents: 0,
        expenseZarCents: 95_000,
        photoUrls: ["https://fixture.public.blob.vercel-storage.com/receipt.pdf"],
        deletedAt: null,
      },
    ]);
    mocks.mileageFindMany.mockResolvedValue([]);
    mocks.noteFindMany.mockResolvedValue([]);
    mocks.docFindMany.mockResolvedValue([]);
    mocks.workOrderFindMany.mockResolvedValue([]);
    mocks.rtoDriverFindMany.mockResolvedValue([]);
    mocks.rtoAgreementFindMany.mockResolvedValue([]);
    mocks.bankAgreementFindMany.mockResolvedValue([]);
    mocks.staffFindMany.mockResolvedValue([
      {
        id: "staff-1",
        name: "Thabo M.",
        email: "thabo@nita.co.za",
        status: "ACTIVE",
        createdAt: new Date("2026-11-01T00:00:00Z"),
        updatedAt: new Date("2026-11-01T00:00:00Z"),
      },
    ]);
    mocks.changeRequestFindMany.mockResolvedValue([]);
    mocks.auditCreate.mockResolvedValue({ id: "bkp-audit-1" });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("builds a deterministic SHA-256 snapshot and excludes staff password hashes", async () => {
    const snapshot = await buildFleetBackupSnapshot();
    expect(snapshot.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(snapshot.counts).toMatchObject({
      vehicles: 1,
      activeVehicles: 1,
      transactions: 1,
      staffAccounts: 1,
      receiptAttachments: 1,
      totalRecords: 3,
    });
    expect(snapshot.financialTotals).toEqual({
      incomeZarCents: 0,
      expenseZarCents: 95_000,
      netProfitZarCents: -95_000,
    });
    expect(mocks.staffFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.not.objectContaining({ passwordHash: true }),
      })
    );
  });

  it("enforces constant-time Bearer secret verification on /api/cron/backup", async () => {
    vi.stubEnv("CRON_SECRET", "c".repeat(32));

    const unauthorized = await cronBackupGet(
      new Request("https://fleet.example/api/cron/backup", {
        headers: { authorization: "Bearer wrong-secret" },
      })
    );
    expect(unauthorized.status).toBe(401);
    expect(mocks.vehicleFindMany).not.toHaveBeenCalled();

    const authorized = await cronBackupGet(
      new Request("https://fleet.example/api/cron/backup", {
        headers: { authorization: `Bearer ${"c".repeat(32)}` },
      })
    );
    expect(authorized.status).toBe(200);
    const body = await authorized.json();
    expect(body.status).toBe("ok");
    expect(body.backup.trigger).toBe("SCHEDULED_CRON");
    expect(body.backup.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(mocks.auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          scope: "BACKUP",
          action: "BACKUP_COMPLETED",
          actor: "system",
        }),
      })
    );
  });

  it("sends an email digest when requested and Gmail credentials are configured", async () => {
    vi.stubEnv("GMAIL_USER", "alerts@nita.co.za");
    vi.stubEnv("GMAIL_APP_PASSWORD", "app-password-1234");
    mocks.sendEmail.mockResolvedValue(undefined);

    const summary = await runAutomatedBackup({
      trigger: "MANUAL_ADMIN",
      actor: "admin",
      actorName: "Administrator",
      sendEmail: true,
    });

    expect(summary.emailSent).toBe(true);
    expect(mocks.sendEmail).toHaveBeenCalledOnce();
  });
});
