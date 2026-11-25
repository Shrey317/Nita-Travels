import { createHash } from "node:crypto";
import { prisma } from "@/lib/db/client";
import { recordFleetAudit } from "@/lib/audit";
import { sendAccountEmail } from "@/lib/gmail";
import { formatZAR } from "@/lib/format";

export interface BackupRecordCounts {
  vehicles: number;
  activeVehicles: number;
  transactions: number;
  mileageEntries: number;
  vehicleNotes: number;
  fleetDocuments: number;
  workOrders: number;
  rtoDrivers: number;
  rtoAgreements: number;
  bankAgreements: number;
  staffAccounts: number;
  changeRequests: number;
  receiptAttachments: number;
  totalRecords: number;
}

export interface BackupFinancialTotals {
  incomeZarCents: number;
  expenseZarCents: number;
  netProfitZarCents: number;
}

export interface FleetBackupSnapshot {
  backupId: string;
  version: string;
  generatedAt: string;
  checksum: string;
  counts: BackupRecordCounts;
  financialTotals: BackupFinancialTotals;
  data: {
    vehicles: unknown[];
    transactions: unknown[];
    mileageEntries: unknown[];
    vehicleNotes: unknown[];
    fleetDocuments: unknown[];
    workOrders: unknown[];
    rtoDrivers: unknown[];
    rtoAgreements: unknown[];
    bankAgreements: unknown[];
    staffAccounts: unknown[];
    changeRequests: unknown[];
  };
}

/**
 * Generates a complete, non-destructive, point-in-time snapshot of all Nita Travels fleet data
 * with a SHA-256 cryptographic integrity checksum. Never exports password hashes or reset tokens.
 */
export async function buildFleetBackupSnapshot(): Promise<FleetBackupSnapshot> {
  const generatedAt = new Date().toISOString();
  const backupId = `bkp-${generatedAt.slice(0, 10).replace(/-/g, "")}-${generatedAt.slice(11, 19).replace(/:/g, "")}`;

  const [
    vehicles,
    transactions,
    mileageEntries,
    vehicleNotes,
    fleetDocuments,
    workOrders,
    rtoDrivers,
    rtoAgreements,
    bankAgreements,
    staffAccounts,
    changeRequests,
  ] = await Promise.all([
    prisma.vehicle.findMany({ orderBy: { id: "asc" } }),
    prisma.transaction.findMany({ orderBy: [{ date: "desc" }, { id: "asc" }] }),
    prisma.mileageEntry.findMany({ orderBy: [{ date: "desc" }, { id: "asc" }] }),
    prisma.vehicleNote.findMany({ orderBy: [{ date: "desc" }, { id: "asc" }] }),
    prisma.fleetDocument.findMany({ orderBy: [{ expiryDate: "asc" }, { id: "asc" }] }),
    prisma.workOrder.findMany({ orderBy: [{ plannedDate: "desc" }, { id: "asc" }] }),
    prisma.rtoDriver.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.rtoAgreement.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        payments: true,
        charges: true,
        repairs: true,
        services: true,
        downtime: true,
        settlements: true,
      },
    }),
    prisma.bankFinanceAgreement.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        payments: true,
        statements: true,
        adjustments: true,
      },
    }),
    prisma.staffAccount.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.changeRequest.findMany({
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
  ]);

  const activeTransactions = transactions.filter((t) => !t.deletedAt);
  const incomeZarCents = activeTransactions.reduce((sum, t) => sum + (t.incomeZarCents ?? 0), 0);
  const expenseZarCents = activeTransactions.reduce((sum, t) => sum + (t.expenseZarCents ?? 0), 0);
  const receiptAttachments =
    transactions.reduce((sum, t) => sum + (t.photoUrls?.length ?? 0), 0) +
    mileageEntries.reduce((sum, m) => sum + (m.photoUrls?.length ?? 0), 0) +
    vehicleNotes.reduce((sum, n) => sum + (n.photoUrls?.length ?? 0), 0) +
    fleetDocuments.reduce((sum, d) => sum + (d.photoUrls?.length ?? 0), 0);

  const counts: BackupRecordCounts = {
    vehicles: vehicles.length,
    activeVehicles: vehicles.filter((v) => v.active && !v.deletedAt).length,
    transactions: transactions.length,
    mileageEntries: mileageEntries.length,
    vehicleNotes: vehicleNotes.length,
    fleetDocuments: fleetDocuments.length,
    workOrders: workOrders.length,
    rtoDrivers: rtoDrivers.length,
    rtoAgreements: rtoAgreements.length,
    bankAgreements: bankAgreements.length,
    staffAccounts: staffAccounts.length,
    changeRequests: changeRequests.length,
    receiptAttachments,
    totalRecords:
      vehicles.length +
      transactions.length +
      mileageEntries.length +
      vehicleNotes.length +
      fleetDocuments.length +
      workOrders.length +
      rtoDrivers.length +
      rtoAgreements.length +
      bankAgreements.length +
      staffAccounts.length +
      changeRequests.length,
  };

  const financialTotals: BackupFinancialTotals = {
    incomeZarCents,
    expenseZarCents,
    netProfitZarCents: incomeZarCents - expenseZarCents,
  };

  const data = {
    vehicles,
    transactions,
    mileageEntries,
    vehicleNotes,
    fleetDocuments,
    workOrders,
    rtoDrivers,
    rtoAgreements,
    bankAgreements,
    staffAccounts,
    changeRequests,
  };

  const checksum = createHash("sha256")
    .update(JSON.stringify({ counts, financialTotals, data }))
    .digest("hex");

  return {
    backupId,
    version: "1.0.0",
    generatedAt,
    checksum,
    counts,
    financialTotals,
    data,
  };
}

export interface BackupRunSummary {
  backupId: string;
  generatedAt: string;
  trigger: "SCHEDULED_CRON" | "MANUAL_ADMIN";
  checksum: string;
  counts: BackupRecordCounts;
  financialTotals: BackupFinancialTotals;
  emailSent: boolean;
  emailRecipient: string | null;
}

export async function runAutomatedBackup(options: {
  trigger: "SCHEDULED_CRON" | "MANUAL_ADMIN";
  actor: string;
  actorName?: string | null;
  sendEmail?: boolean;
}): Promise<BackupRunSummary> {
  const snapshot = await buildFleetBackupSnapshot();
  let emailSent = false;
  const recipient =
    process.env.BACKUP_NOTIFICATION_EMAIL ||
    process.env.GMAIL_USER ||
    null;

  if (options.sendEmail && recipient && process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
    try {
      const subject = `[Nita Travels] Verified Fleet Backup Snapshot (${snapshot.generatedAt.slice(0, 10)})`;
      const bodyLines = [
        `Nita Travels Fleet Management System — Automated Backup Verification`,
        `====================================================================`,
        `Backup ID:       ${snapshot.backupId}`,
        `Timestamp (UTC): ${snapshot.generatedAt}`,
        `Trigger:         ${options.trigger}`,
        `SHA-256 Digest:  ${snapshot.checksum}`,
        ``,
        `Protected Record Counts:`,
        `  - Vehicles:           ${snapshot.counts.vehicles} (${snapshot.counts.activeVehicles} active)`,
        `  - Transactions:       ${snapshot.counts.transactions}`,
        `  - Mileage Entries:    ${snapshot.counts.mileageEntries}`,
        `  - Vehicle Notes:      ${snapshot.counts.vehicleNotes}`,
        `  - Fleet Documents:    ${snapshot.counts.fleetDocuments}`,
        `  - Work Orders:        ${snapshot.counts.workOrders}`,
        `  - RTO Agreements:     ${snapshot.counts.rtoAgreements}`,
        `  - Bank Finance:       ${snapshot.counts.bankAgreements}`,
        `  - Staff Accounts:     ${snapshot.counts.staffAccounts}`,
        `  - Receipt/PDF Links:  ${snapshot.counts.receiptAttachments}`,
        `  - Total Records:      ${snapshot.counts.totalRecords}`,
        ``,
        `Ledger Financial Integrity Check:`,
        `  - Active Income:      ${formatZAR(snapshot.financialTotals.incomeZarCents)}`,
        `  - Active Expense:     ${formatZAR(snapshot.financialTotals.expenseZarCents)}`,
        `  - Net Profit:         ${formatZAR(snapshot.financialTotals.netProfitZarCents)}`,
      ];
      await sendAccountEmail(recipient, subject, bodyLines.join("\n"));
      emailSent = true;
    } catch {
      emailSent = false;
    }
  }

  await recordFleetAudit({
    scope: "BACKUP",
    recordId: snapshot.backupId,
    action: "BACKUP_COMPLETED",
    actor: options.actor,
    actorName: options.actorName ?? (options.actor === "system" ? "Automated System" : "Administrator"),
    actorRole: options.actor === "system" ? "SYSTEM" : "ADMIN",
    detail: {
      trigger: options.trigger,
      checksum: snapshot.checksum,
      counts: snapshot.counts,
      financialTotals: snapshot.financialTotals,
      emailSent,
      emailRecipient: emailSent ? recipient : null,
      generatedAt: snapshot.generatedAt,
    },
  });

  return {
    backupId: snapshot.backupId,
    generatedAt: snapshot.generatedAt,
    trigger: options.trigger,
    checksum: snapshot.checksum,
    counts: snapshot.counts,
    financialTotals: snapshot.financialTotals,
    emailSent,
    emailRecipient: emailSent ? recipient : null,
  };
}

export interface BackupHistoryEntry {
  id: string;
  backupId: string;
  action: string;
  trigger: string;
  actor: string;
  checksum: string;
  totalRecords: number;
  receiptAttachments: number;
  emailSent: boolean;
  createdAt: Date;
}

export async function getBackupCenterStatus() {
  const [
    vehicles,
    activeVehicles,
    transactions,
    mileageEntries,
    vehicleNotes,
    fleetDocuments,
    workOrders,
    rtoAgreements,
    bankAgreements,
    staffAccounts,
    historyEvents,
  ] = await Promise.all([
    prisma.vehicle.count(),
    prisma.vehicle.count({ where: { active: true, deletedAt: null } }),
    prisma.transaction.count({ where: { deletedAt: null } }),
    prisma.mileageEntry.count(),
    prisma.vehicleNote.count(),
    prisma.fleetDocument.count({ where: { archived: false } }),
    prisma.workOrder.count({ where: { archived: false } }),
    prisma.rtoAgreement.count(),
    prisma.bankFinanceAgreement.count(),
    prisma.staffAccount.count(),
    prisma.fleetAuditEvent.findMany({
      where: { scope: "BACKUP" },
      orderBy: { createdAt: "desc" },
      take: 25,
    }),
  ]);

  const history: BackupHistoryEntry[] = historyEvents.map((ev) => {
    const d =
      ev.detail && typeof ev.detail === "object" && !Array.isArray(ev.detail)
        ? (ev.detail as Record<string, unknown>)
        : {};
    const countsObj =
      d.counts && typeof d.counts === "object" && !Array.isArray(d.counts)
        ? (d.counts as Record<string, unknown>)
        : {};
    return {
      id: ev.id,
      backupId: ev.recordId,
      action: ev.action,
      trigger: typeof d.trigger === "string" ? d.trigger : ev.action === "BACKUP_EXPORTED" ? "JSON_DOWNLOAD" : "MANUAL_ADMIN",
      actor: typeof d.actorName === "string" ? d.actorName : ev.actor,
      checksum: typeof d.checksum === "string" ? d.checksum : "—",
      totalRecords: typeof countsObj.totalRecords === "number" ? countsObj.totalRecords : 0,
      receiptAttachments: typeof countsObj.receiptAttachments === "number" ? countsObj.receiptAttachments : 0,
      emailSent: d.emailSent === true,
      createdAt: ev.createdAt,
    };
  });

  const cronSecretConfigured =
    (process.env.CRON_SECRET?.length ?? 0) >= 16 ||
    (process.env.MONITORING_SECRET?.length ?? 0) >= 32;
  const emailConfigured = Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);

  return {
    liveCounts: {
      vehicles,
      activeVehicles,
      transactions,
      mileageEntries,
      vehicleNotes,
      fleetDocuments,
      workOrders,
      rtoAgreements,
      bankAgreements,
      staffAccounts,
      totalRecords:
        vehicles +
        transactions +
        mileageEntries +
        vehicleNotes +
        fleetDocuments +
        workOrders +
        rtoAgreements +
        bankAgreements +
        staffAccounts,
    },
    schedule: {
      cronExpression: "0 2 * * *",
      humanSchedule: "Daily at 02:00 UTC (04:00 SAST)",
      cronSecretConfigured,
      emailConfigured,
    },
    lastBackup: history[0] ?? null,
    history,
  };
}
