import { NextResponse } from 'next/server';
import { requireSession, handleApiError } from '@/lib/api-response';
import { prisma } from '@/lib/db/client';
import { documentSchema } from '@/lib/schemas/operations.schema';
import { verifyNewAttachments } from '@/lib/verify-attachments';
import { invalidateFleetData } from '@/lib/invalidate-fleet';
import { recordFleetAudit } from '@/lib/audit';
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const data = documentSchema.parse(await request.json());
    await verifyNewAttachments(data.photoUrls, []);
    const record = await prisma.$transaction(async tx => {
      await tx.vehicle.findUniqueOrThrow({ where: { id: data.vehicleId, deletedAt: null } });
      return tx.fleetDocument.create({ data });
    });
    await recordFleetAudit({
      scope: 'DOCUMENT',
      recordId: record.id,
      action: 'CREATED',
      actor: session.staffId ?? 'admin',
      actorName: session.user?.name ?? null,
      actorRole: session.staffRole ?? 'ADMIN',
      detail: { vehicleId: record.vehicleId, title: record.title, documentType: record.documentType },
    });
    invalidateFleetData();
    return NextResponse.json({ record }, { status: 201 });
  } catch (error) { return handleApiError(error); }
}
