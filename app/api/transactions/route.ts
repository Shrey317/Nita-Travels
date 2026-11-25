export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { getTransactions, createTransaction } from "@/lib/db/transactions";
import { requireSession, handleApiError } from "@/lib/api-response";
import { DEFAULT_PAGE_SIZE } from "@/lib/constants";
import { parseListQuery } from "@/lib/query-filters";
import { invalidateFleetData } from "@/lib/invalidate-fleet";
import { recordFleetAudit } from "@/lib/audit";

export async function GET(request: NextRequest) {
  try {
    await requireSession();
    const sp = request.nextUrl.searchParams;
    const result = await getTransactions({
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
    const transaction = await createTransaction(body);
    await recordFleetAudit({
      scope: "TRANSACTION",
      recordId: transaction.id,
      action: "CREATED",
      actor: session.staffId ?? "admin",
      actorName: session.user?.name ?? null,
      actorRole: session.staffRole ?? "ADMIN",
      detail: {
        vehicleId: transaction.vehicleId,
        category: transaction.category,
        incomeZarCents: transaction.incomeZarCents,
        expenseZarCents: transaction.expenseZarCents,
        mileageKm: transaction.mileageKm,
        attachmentCount: transaction.photoUrls?.length ?? 0,
      },
    });
    invalidateFleetData();
    return NextResponse.json({ transaction }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
