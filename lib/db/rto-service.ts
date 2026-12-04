import { prisma, TRANSACTION_OPTIONS } from './client';
import { lockAgreement, operational } from './rto';
import { audit } from './fleet-assignment';
import { ConflictError, ValidationError } from '../errors';
import { serviceCompletionSchema, servicePlanSchema } from '../schemas/rto.schema';
import {
  buildRtoServiceOverview,
  type RtoServiceOverviewSummary,
  type RtoVehicleServiceRow,
} from '../rto-service-status';

export async function planRtoService(input: unknown, actor: string) {
  const data = servicePlanSchema.parse(input);
  return prisma.$transaction(async tx => {
    const agreement = await lockAgreement(tx, data.agreementId); operational(agreement.status);
    if (data.date < agreement.startDate) throw new ValidationError('Planned service cannot precede the agreement.');
    const row = await tx.rtoService.create({ data: { ...data, status: 'PLANNED', plannedDate: data.date, odometerKm: data.targetMileageKm, cost: 0 } });
    await audit(tx, 'RTO', agreement.id, 'SERVICE_PLANNED', actor, { serviceId: row.id, targetMileageKm: data.targetMileageKm, date: data.date.toISOString() }); return row;
  }, TRANSACTION_OPTIONS);
}
export async function completeRtoService(input: unknown, actor: string) {
  const data = serviceCompletionSchema.parse(input);
  return prisma.$transaction(async tx => {
    const agreement = await lockAgreement(tx, data.agreementId); operational(agreement.status);
    const service = await tx.rtoService.findFirstOrThrow({ where: { id: data.serviceId, agreementId: agreement.id } });
    if (service.status !== 'PLANNED') throw new ConflictError('Only planned servicing can be completed.');
    if (data.date < agreement.startDate || data.date > new Date()) throw new ValidationError('Actual servicing must be within the agreement and cannot be future dated.');
    const result = await tx.rtoService.update({ where: { id: service.id }, data: { status: 'COMPLETED', date: data.date, odometerKm: data.odometerKm, cost: data.cost } });
    await tx.vehicle.updateMany({ where: { id: agreement.vehicleId, currentMileageKm: { lt: data.odometerKm } }, data: { currentMileageKm: data.odometerKm } });
    await audit(tx, 'RTO', agreement.id, 'SERVICE_COMPLETED', actor, { serviceId: service.id, actualMileageKm: data.odometerKm, companyCost: data.cost }); return result;
  }, TRANSACTION_OPTIONS);
}

const ACTIVE_AGREEMENT_STATUSES = ['ACTIVE', 'SUSPENDED', 'IN_DEFAULT'];

export async function getRtoServiceOverview(searchQuery?: string): Promise<{
  rows: RtoVehicleServiceRow[];
  summary: RtoServiceOverviewSummary;
}> {
  const q = searchQuery?.trim().toLowerCase() ?? '';
  const vehicles = await prisma.vehicle.findMany({
    where: {
      deletedAt: null,
      active: true,
      assignments: { some: { module: 'RENT_TO_OWN', endsAt: null } },
    },
    select: {
      id: true,
      registration: true,
      make: true,
      model: true,
      modelYear: true,
      handlerName: true,
      currentMileageKm: true,
      serviceIntervalKm: true,
      rtoAgreements: {
        orderBy: [{ createdAt: 'desc' }],
        select: {
          id: true,
          number: true,
          status: true,
          driver: { select: { name: true } },
          services: {
            orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
            select: {
              id: true,
              date: true,
              odometerKm: true,
              intervalKm: true,
              workshop: true,
              description: true,
              cost: true,
              status: true,
              plannedDate: true,
              targetMileageKm: true,
            },
          },
        },
      },
    },
    orderBy: { id: 'asc' },
  });

  const inputs = vehicles
    .map((v) => {
      const primaryAgreement =
        v.rtoAgreements.find((a) => ACTIVE_AGREEMENT_STATUSES.includes(a.status)) ??
        v.rtoAgreements[0] ??
        null;
      const allServices = v.rtoAgreements.flatMap((a) => a.services);
      return {
        vehicleId: v.id,
        registration: v.registration,
        make: v.make,
        model: v.model,
        modelYear: v.modelYear,
        handlerName: v.handlerName,
        currentMileageKm: v.currentMileageKm,
        serviceIntervalKm: v.serviceIntervalKm,
        agreementId: primaryAgreement?.id ?? null,
        agreementNumber: primaryAgreement?.number ?? null,
        agreementStatus: primaryAgreement?.status ?? null,
        driverName: primaryAgreement?.driver.name ?? null,
        services: allServices,
      };
    })
    .filter((item) => {
      if (!q) return true;
      return (
        item.vehicleId.toLowerCase().includes(q) ||
        item.registration.toLowerCase().includes(q) ||
        (item.driverName ?? '').toLowerCase().includes(q) ||
        (item.agreementNumber ?? '').toLowerCase().includes(q) ||
        (item.handlerName ?? '').toLowerCase().includes(q)
      );
    });

  return buildRtoServiceOverview(inputs);
}
