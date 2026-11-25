import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/client";
import { csvEscape } from "@/lib/csv";
import { formatDate, formatZAR, formatKm } from "@/lib/format";
import { businessToday } from "@/lib/date-ranges";
import { DEFAULT_PAGE_SIZE } from "@/lib/constants";

export const AUDIT_SCOPES = [
  "TRANSACTION",
  "MILEAGE",
  "NOTE",
  "VEHICLE",
  "DOCUMENT",
  "WORK_ORDER",
  "STAFF",
  "APPROVAL",
  "BACKUP",
  "RTO",
  "BANK",
  "FLEET",
] as const;

export type AuditScope = (typeof AUDIT_SCOPES)[number];

export const AUDIT_SCOPE_LABELS: Record<string, string> = {
  TRANSACTION: "Transaction",
  MILEAGE: "Mileage Log",
  NOTE: "Vehicle Note",
  VEHICLE: "Vehicle",
  DOCUMENT: "Document",
  WORK_ORDER: "Work Order",
  STAFF: "Users & Access",
  APPROVAL: "Change Approval",
  BACKUP: "System Backup",
  RTO: "Rent-to-Own",
  BANK: "Bank Finance",
  FLEET: "Fleet Assignment",
};

export interface RecordAuditParams {
  scope: string;
  recordId: string;
  action: string;
  actor: string;
  actorName?: string | null;
  actorRole?: string | null;
  detail?: Record<string, unknown>;
}

/**
 * Persists an immutable audit trail event in FleetAuditEvent.
 * Safe against partial unit-test Prisma mocks where fleetAuditEvent may not be stubbed.
 */
export async function recordFleetAudit(
  params: RecordAuditParams,
  client: { fleetAuditEvent?: { create?: typeof prisma.fleetAuditEvent.create } } = prisma
): Promise<void> {
  if (typeof client?.fleetAuditEvent?.create !== "function") return;
  try {
    const cleanDetail = JSON.parse(
      JSON.stringify({
        ...(params.detail ?? {}),
        ...(params.actorName ? { actorName: params.actorName } : {}),
        ...(params.actorRole ? { actorRole: params.actorRole } : {}),
      })
    ) as Prisma.InputJsonValue;

    await client.fleetAuditEvent.create({
      data: {
        scope: params.scope,
        recordId: params.recordId,
        action: params.action,
        actor: params.actor || "admin",
        detail: cleanDetail,
      },
    });
  } catch {
    // Non-fatal in test mocks or isolated read contexts
  }
}

export interface RecordAttribution {
  createdBy: string;
  createdByRole: string;
  createdAt?: Date;
  updatedBy?: string;
  updatedAt?: Date;
}

function resolveActorDisplay(
  actorId: string,
  detail: unknown,
  staffMap: Map<string, { name: string; email: string }>
): { name: string; role: string } {
  const detailObj =
    detail && typeof detail === "object" && !Array.isArray(detail)
      ? (detail as Record<string, unknown>)
      : {};
  const explicitName = typeof detailObj.actorName === "string" ? detailObj.actorName.trim() : "";
  const explicitRole = typeof detailObj.actorRole === "string" ? detailObj.actorRole.trim() : "";

  if (actorId === "system" || actorId === "cron") {
    return { name: "Automated System", role: "SYSTEM" };
  }
  if (actorId === "admin" || explicitRole === "ADMIN") {
    return {
      name: explicitName && explicitName !== "admin" ? explicitName : "Administrator",
      role: "ADMIN",
    };
  }
  const staff = staffMap.get(actorId);
  if (staff) {
    return { name: staff.name, role: explicitRole || "MANAGER" };
  }
  if (explicitName) {
    return { name: explicitName, role: explicitRole || "MANAGER" };
  }
  return { name: actorId, role: explicitRole || "MANAGER" };
}

/**
 * Resolves row-level "Logged by / Updated by" attributions for Transactions, Mileage, and Notes tables.
 */
export async function getRecordAttributions(
  scope: string,
  recordIds: string[]
): Promise<Record<string, RecordAttribution>> {
  if (recordIds.length === 0) return {};
  if (typeof prisma.fleetAuditEvent?.findMany !== "function") return {};

  try {
    const events = await prisma.fleetAuditEvent.findMany({
      where: { scope, recordId: { in: recordIds } },
      orderBy: { createdAt: "asc" },
    });
    if (events.length === 0) return {};

    const staffIds = [
      ...new Set(
        events
          .map((e) => e.actor)
          .filter((id) => id && id !== "admin" && id !== "system" && id !== "cron")
      ),
    ];

    const staffAccounts =
      staffIds.length > 0 && typeof prisma.staffAccount?.findMany === "function"
        ? await prisma.staffAccount.findMany({
            where: { id: { in: staffIds } },
            select: { id: true, name: true, email: true },
          })
        : [];
    const staffMap = new Map(staffAccounts.map((s) => [s.id, { name: s.name, email: s.email }]));

    const result: Record<string, RecordAttribution> = {};
    for (const event of events) {
      const actorInfo = resolveActorDisplay(event.actor, event.detail, staffMap);
      const existing = result[event.recordId];
      if (!existing || event.action === "CREATED") {
        result[event.recordId] = {
          createdBy: actorInfo.name,
          createdByRole: actorInfo.role,
          createdAt: event.createdAt,
          ...(existing?.updatedBy ? { updatedBy: existing.updatedBy, updatedAt: existing.updatedAt } : {}),
        };
      } else {
        existing.updatedBy = actorInfo.name;
        existing.updatedAt = event.createdAt;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function formatAuditDetailSummary(
  scope: string,
  action: string,
  recordId: string,
  detail: unknown
): string {
  const d =
    detail && typeof detail === "object" && !Array.isArray(detail)
      ? (detail as Record<string, unknown>)
      : {};

  const vehicleLabel = typeof d.vehicleId === "string" && d.vehicleId ? d.vehicleId : null;
  const attachmentCount = typeof d.attachmentCount === "number" ? d.attachmentCount : 0;
  const attachmentSuffix =
    attachmentCount > 0
      ? ` · ${attachmentCount} receipt/file${attachmentCount === 1 ? "" : "s"} attached`
      : "";

  if (scope === "TRANSACTION") {
    const category = typeof d.category === "string" ? d.category : "Transaction";
    const incomeCents = typeof d.incomeZarCents === "number" ? d.incomeZarCents : 0;
    const expenseCents = typeof d.expenseZarCents === "number" ? d.expenseZarCents : 0;
    const amountText =
      incomeCents > 0
        ? `+${formatZAR(incomeCents)} income`
        : expenseCents > 0
          ? `-${formatZAR(expenseCents)} expense`
          : "R0.00";
    const kmText = typeof d.mileageKm === "number" ? ` at ${formatKm(d.mileageKm)}` : "";
    return `${action === "CREATED" ? "Logged" : action === "DELETED" ? "Deleted" : "Updated"} ${category} (${amountText})${vehicleLabel ? ` for ${vehicleLabel}` : ""}${kmText}${attachmentSuffix}`;
  }

  if (scope === "MILEAGE") {
    const currentKm = typeof d.currentMileageKm === "number" ? formatKm(d.currentMileageKm) : null;
    const distanceKm = typeof d.distanceDrivenKm === "number" ? `+${formatKm(d.distanceDrivenKm)}` : null;
    return `${action === "CREATED" ? "Logged" : action === "DELETED" ? "Deleted" : "Updated"} odometer reading${currentKm ? ` ${currentKm}` : ""}${distanceKm ? ` (${distanceKm})` : ""}${vehicleLabel ? ` for ${vehicleLabel}` : ""}${attachmentSuffix}`;
  }

  if (scope === "NOTE") {
    const preview = typeof d.notePreview === "string" && d.notePreview ? `: "${d.notePreview}"` : "";
    return `${action === "CREATED" ? "Added" : "Deleted"} vehicle note${vehicleLabel ? ` for ${vehicleLabel}` : ""}${preview}${attachmentSuffix}`;
  }

  if (scope === "VEHICLE") {
    const reg = typeof d.registration === "string" ? ` (${d.registration})` : "";
    const makeModel =
      typeof d.make === "string" && typeof d.model === "string" ? ` ${d.make} ${d.model}` : "";
    return `${action} vehicle ${recordId}${makeModel}${reg}`;
  }

  if (scope === "BACKUP") {
    const trigger = typeof d.trigger === "string" ? d.trigger.replace(/_/g, " ").toLowerCase() : "backup";
    const counts =
      d.counts && typeof d.counts === "object" ? (d.counts as Record<string, unknown>) : {};
    const totalRecords = typeof counts.totalRecords === "number" ? counts.totalRecords : null;
    const checksum = typeof d.checksum === "string" ? d.checksum.slice(0, 12) : null;
    return `Completed ${trigger}${totalRecords !== null ? ` (${totalRecords.toLocaleString()} records protected)` : ""}${checksum ? ` · SHA-256 ${checksum}…` : ""}`;
  }

  if (scope === "STAFF") {
    const targetName = typeof d.name === "string" ? d.name : typeof d.email === "string" ? d.email : recordId;
    const status = typeof d.status === "string" ? ` (status: ${d.status})` : "";
    return `${action.replace(/_/g, " ")} staff account for ${targetName}${status}`;
  }

  if (scope === "APPROVAL") {
    const entity = typeof d.entity === "string" ? d.entity : "record";
    const operation = typeof d.operation === "string" ? d.operation.toLowerCase() : "change";
    return `${action.replace(/_/g, " ")} ${operation} request on ${entity} (${recordId})`;
  }

  // Fallback for RTO, BANK, FLEET, DOCUMENT, WORK_ORDER
  const summaryParts: string[] = [];
  for (const [key, val] of Object.entries(d)) {
    if (key === "actorName" || key === "actorRole" || val === null || val === undefined || val === "") continue;
    if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
      summaryParts.push(`${key}: ${String(val)}`);
    }
  }
  return summaryParts.length > 0
    ? `${action.replace(/_/g, " ")} (${summaryParts.slice(0, 4).join(" · ")})`
    : `${action.replace(/_/g, " ")} on ${recordId}`;
}

export interface AuditTrailFilters {
  scope?: string;
  actor?: string;
  action?: string;
  search?: string;
  dateFrom?: Date;
  dateTo?: Date;
  page?: number;
  limit?: number;
}

export interface AuditTrailItem {
  id: string;
  scope: string;
  scopeLabel: string;
  recordId: string;
  action: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  summary: string;
  detail: unknown;
  createdAt: Date;
}

export interface AuditTrailResult {
  items: AuditTrailItem[];
  total: number;
  page: number;
  limit: number;
  stats: {
    totalEvents: number;
    todayEvents: number;
    uniqueActors: number;
    lastBackupAt: Date | null;
  };
  actors: { id: string; label: string }[];
}

function buildAuditWhere(filters: AuditTrailFilters): Prisma.FleetAuditEventWhereInput {
  const { scope, actor, action, search, dateFrom, dateTo } = filters;
  const endOfDateTo = dateTo
    ? new Date(dateTo.getTime() + 24 * 60 * 60 * 1000 - 1)
    : undefined;

  return {
    ...(scope && scope !== "ALL" ? { scope } : {}),
    ...(actor && actor !== "ALL" ? { actor } : {}),
    ...(action && action !== "ALL" ? { action } : {}),
    ...(dateFrom || endOfDateTo
      ? {
          createdAt: {
            ...(dateFrom ? { gte: dateFrom } : {}),
            ...(endOfDateTo ? { lte: endOfDateTo } : {}),
          },
        }
      : {}),
    ...(search
      ? {
          OR: [
            { recordId: { contains: search, mode: "insensitive" } },
            { action: { contains: search, mode: "insensitive" } },
            { scope: { contains: search, mode: "insensitive" } },
            { actor: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };
}

export async function getAuditTrail(filters: AuditTrailFilters = {}): Promise<AuditTrailResult> {
  const { page = 1, limit = DEFAULT_PAGE_SIZE } = filters;
  const where = buildAuditWhere(filters);
  const todayStart = businessToday();

  const [rows, total, totalEvents, todayEvents, distinctActors, lastBackup, staffAccounts] =
    await Promise.all([
      prisma.fleetAuditEvent.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.fleetAuditEvent.count({ where }),
      prisma.fleetAuditEvent.count(),
      prisma.fleetAuditEvent.count({ where: { createdAt: { gte: todayStart } } }),
      prisma.fleetAuditEvent.findMany({
        distinct: ["actor"],
        select: { actor: true },
      }),
      prisma.fleetAuditEvent.findFirst({
        where: { scope: "BACKUP", action: "BACKUP_COMPLETED" },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      }),
      prisma.staffAccount.findMany({
        select: { id: true, name: true, email: true },
        orderBy: { name: "asc" },
      }),
    ]);

  const staffMap = new Map(staffAccounts.map((s) => [s.id, { name: s.name, email: s.email }]));

  const items: AuditTrailItem[] = rows.map((row) => {
    const actorInfo = resolveActorDisplay(row.actor, row.detail, staffMap);
    return {
      id: row.id,
      scope: row.scope,
      scopeLabel: AUDIT_SCOPE_LABELS[row.scope] ?? row.scope,
      recordId: row.recordId,
      action: row.action,
      actorId: row.actor,
      actorName: actorInfo.name,
      actorRole: actorInfo.role,
      summary: formatAuditDetailSummary(row.scope, row.action, row.recordId, row.detail),
      detail: row.detail,
      createdAt: row.createdAt,
    };
  });

  const actors: { id: string; label: string }[] = [
    { id: "admin", label: "Administrator" },
    ...staffAccounts.map((s) => ({ id: s.id, label: `${s.name} (${s.email})` })),
    { id: "system", label: "Automated System" },
  ];

  return {
    items,
    total,
    page,
    limit,
    stats: {
      totalEvents,
      todayEvents,
      uniqueActors: distinctActors.length,
      lastBackupAt: lastBackup?.createdAt ?? null,
    },
    actors,
  };
}

const AUDIT_CSV_HEADER = [
  "Timestamp (UTC)",
  "Date",
  "Module / Scope",
  "Action",
  "Record ID",
  "Actor Name",
  "Actor Role",
  "Summary",
] as const;

export async function exportAuditTrailToCsv(
  filters: Omit<AuditTrailFilters, "page" | "limit"> = {}
): Promise<string> {
  const where = buildAuditWhere(filters);
  const [rows, staffAccounts] = await Promise.all([
    prisma.fleetAuditEvent.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 5000,
    }),
    prisma.staffAccount.findMany({
      select: { id: true, name: true, email: true },
    }),
  ]);
  const staffMap = new Map(staffAccounts.map((s) => [s.id, { name: s.name, email: s.email }]));

  const lines: string[] = [AUDIT_CSV_HEADER.join(",")];
  for (const row of rows) {
    const actorInfo = resolveActorDisplay(row.actor, row.detail, staffMap);
    const summary = formatAuditDetailSummary(row.scope, row.action, row.recordId, row.detail);
    lines.push(
      [
        row.createdAt.toISOString(),
        formatDate(row.createdAt),
        AUDIT_SCOPE_LABELS[row.scope] ?? row.scope,
        row.action,
        row.recordId,
        actorInfo.name,
        actorInfo.role,
        summary,
      ]
        .map((v) => csvEscape(String(v)))
        .join(",")
    );
  }
  return lines.join("\n");
}
