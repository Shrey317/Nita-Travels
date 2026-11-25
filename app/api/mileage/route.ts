export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getMileageEntries, createMileageEntry } from "@/lib/db/mileage";
import { requireSession, handleApiError } from "@/lib/api-response";
import { DEFAULT_PAGE_SIZE } from "@/lib/constants";
import { parseListQuery } from "@/lib/query-filters";
import { invalidateFleetData } from "@/lib/invalidate-fleet";
import { recordFleetAudit } from "@/lib/audit";

export async function GET(request: NextRequest) {
  try {
    await requireSession();
    const sp = request.nextUrl.searchParams;
    const result = await getMileageEntries({
      ...parseListQuery(sp),
      limit: DEFAULT_PAGE_SIZE,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireSession();
    const body = await request.json();
    const entry = await createMileageEntry(body);
    await recordFleetAudit({
      scope: "MILEAGE",
      recordId: entry.id,
      action: "CREATED",
      actor: session.staffId ?? "admin",
      actorName: session.user?.name ?? null,
      actorRole: session.staffRole ?? "ADMIN",
      detail: {
        vehicleId: entry.vehicleId,
        currentMileageKm: entry.currentMileageKm,
        distanceDrivenKm: entry.distanceDrivenKm,
        attachmentCount: entry.photoUrls?.length ?? 0,
      },
    });
    invalidateFleetData();
    return NextResponse.json({ entry }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
