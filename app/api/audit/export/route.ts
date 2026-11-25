export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, handleApiError } from "@/lib/api-response";
import { exportAuditTrailToCsv } from "@/lib/audit";
import { calendarDateSchema } from "@/lib/schemas/common.schema";

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    const sp = request.nextUrl.searchParams;
    const scope = sp.get("scope") ?? undefined;
    const actor = sp.get("actor") ?? undefined;
    const search = sp.get("search")?.trim() || undefined;
    const dateFromRaw = sp.get("dateFrom");
    const dateToRaw = sp.get("dateTo");
    const dateFrom = dateFromRaw ? calendarDateSchema.parse(dateFromRaw) : undefined;
    const dateTo = dateToRaw ? calendarDateSchema.parse(dateToRaw) : undefined;

    const csv = await exportAuditTrailToCsv({
      scope,
      actor,
      search,
      dateFrom,
      dateTo,
    });

    const today = new Date().toISOString().slice(0, 10);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="nita-travels-audit-trail-${today}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
