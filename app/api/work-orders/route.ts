import { NextResponse } from 'next/server';
import { requireSession, handleApiError } from '@/lib/api-response';
import { prisma } from '@/lib/db/client';
import { workOrderSchema } from '@/lib/schemas/operations.schema';
import { validateWorkOrderExpense } from '@/lib/work-order-validation';
import { invalidateFleetData } from '@/lib/invalidate-fleet';
import { assertRentalDate } from '@/lib/db/fleet-assignment';
import { recordFleetAudit } from '@/lib/audit';
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const data = workOrderSchema.parse(await request.json());
    const record = await prisma.$transaction(async tx => {
      await tx.vehicle.findUniqueOrThrow({ where: { id: data.vehicleId, deletedAt: null } });
      await assertRentalDate(tx, data.vehicleId, data.plannedDate);
      await validateWorkOrderExpense(tx, data.vehicleId, data.expenseTransactionId);
      return tx.workOrder.create({ data });
    });
    await recordFleetAudit({
      scope: 'WORK_ORDER',
      recordId: record.id,
      action: 'CREATED',
      actor: session.staffId ?? 'admin',
      actorName: session.user?.name ?? null,
      actorRole: session.staffRole ?? 'ADMIN',
      detail: { vehicleId: record.vehicleId, title: record.title, kind: record.kind },
    });
    invalidateFleetData();
    return NextResponse.json({ record }, { status: 201 });
  } catch (error) { return handleApiError(error); }
}
