import { RtoTimeline } from '@/components/fleet-expansion/rto-timeline';
import { RtoCompletion } from '@/components/fleet-expansion/rto-completion';
import { RtoCosts } from '@/components/fleet-expansion/rto-costs';
import { RtoPaymentHistory } from '@/components/fleet-expansion/rto-payment-history';
import { CarDetails } from '@/components/fleet-expansion/car-details';
import { MonthlyMileage } from '@/components/fleet-expansion/monthly-mileage';
import { paymentSummary, depositProgress, rtoStatusLabel } from '@/lib/rto-summary';
import { getFollowUps } from '@/lib/db/rto-follow-ups';
import { businessToday } from '@/lib/date-ranges';
import { money, sumMoney } from '@/lib/rto';
import { WeeklyPaymentForm } from '@/components/fleet-expansion/weekly-payment-form';

import { requireSession } from '@/lib/api-response';
import { getRtoAgreement } from '@/lib/db/rto';
import { ActionForm, DocumentForm, type Field } from '@/components/fleet-expansion/action-form';
import { DataTable, Metrics, ModuleHeader, ModuleLinks, day, zar } from '@/components/fleet-expansion/presentation';
import { installmentBalance, transitions } from '@/lib/rto';
import { deriveServiceStatus, badgeLabel } from '@/lib/service';
import { prisma } from '@/lib/db/client';
export const dynamic = 'force-dynamic';
export default async function AgreementPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const session = await requireSession(); const a = await getRtoAgreement((await params).id); const admin = session.staffRole === 'ADMIN';
  const replacements = admin ? await prisma.vehicle.findMany({ where: { active: true, deletedAt: null, availability: 'AVAILABLE', assignments: { some: { module: 'UNASSIGNED', endsAt: null } }, replacementDowntime: { none: { replacementReturnedAt: null } } }, select: { id: true, registration: true } }) : [];
  const tabs = ['overview', 'entries', 'payments', 'costs', 'service', 'documents'];
  const extraTabs = ['mileage', 'downtime', 'settlements', 'completion'];
  const requested = (await searchParams).tab ?? 'overview';
  const tab = requested === 'repairs' ? 'costs' : [...tabs, ...extraTabs].includes(requested) ? requested : 'overview';
  const completedServices = a.services.filter((s) => s.status === 'COMPLETED');
  const latestCompletedService = completedServices[0] ?? null;
  const serviceIntervalKm = latestCompletedService?.intervalKm ?? 15000;
  const serviceStatus = deriveServiceStatus(latestCompletedService ? latestCompletedService.odometerKm : null, serviceIntervalKm, a.vehicle.currentMileageKm);
  const totalServiceCost = sumMoney(completedServices.map((s) => s.cost));
  const sections: Record<string, string> = { status: 'overview', payments: 'payments', 'weekly-payment': 'entries', reversal: 'payments', charges: 'payments', 'adjust-installment': 'payments', mileage: 'mileage', 'reconcile-mileage': 'mileage', 'correct-mileage': 'mileage', repairs: 'repairs', 'manual-repair': 'repairs', 'repair-quotation': 'repairs', 'repair-approval': 'repairs', 'repair-invoice': 'repairs', 'repair-paid': 'repairs', services: 'service', 'plan-service': 'service', 'complete-service': 'service', downtime: 'downtime', 'close-downtime': 'downtime', 'correct-downtime': 'downtime', settlement: 'settlements' };
  const today = businessToday();
  const summary = paymentSummary([
    ...a.installments.map(week => ({ date: week.effectiveDueDate, amount: money(week.balance).plus(week.depositBalance).toFixed(2) })),
    ...a.charges.map(charge => ({ date: charge.date, amount: installmentBalance(charge.amount, charge.allocations).toFixed(2) })),
  ], today);
  const deposit = depositProgress(a.depositRemaining);
  const followUps = await getFollowUps([a.id]);
  const balanceLeft = sumMoney([a.scheduledBalance, a.depositRemaining, a.chargeBalance]);
  const fixed = { agreementId: a.id }; const date: Field = { name: 'date', label: 'Date', type: 'date' };
  const action = (title: string, endpoint: string, fields: Field[], description?: string) => (sections[endpoint] === tab || tab === 'costs' && ['repairs','manual-repair','services'].includes(endpoint) || tab === 'costs' && sections[endpoint] === 'repairs') ? <ActionForm successHref={tab === 'costs' ? `/rent-to-own/agreements/${a.id}?tab=costs` : tab === 'service' ? `/rent-to-own/agreements/${a.id}?tab=service` : undefined} title={title} endpoint={`/api/rent-to-own/${endpoint}`} fixed={fixed} fields={fields} description={description} initiallyOpen={endpoint === 'weekly-payment'} /> : null;
  return <><ModuleLinks /><ModuleHeader title={a.number} description={`${a.vehicleId} · ${a.vehicle.registration} · ${a.driver.name} · ${rtoStatusLabel[a.status]}`} />
    <nav aria-label="Agreement sections" className="mb-5 flex flex-wrap gap-2">{tabs.map(t => <a key={t} aria-current={tab === t ? 'page' : undefined} className={`rounded-lg border px-3 py-2 text-sm capitalize ${tab === t ? 'bg-primary text-white' : 'border-border'}`} href={`/rent-to-own/agreements/${a.id}?tab=${t}`}>{{ overview: 'Summary', costs: 'Car costs', service: 'Service', entries: 'Add payment', payments: 'Payment history', mileage: 'Mileage', repairs: 'Repairs', downtime: 'Time off road', documents: 'Files', settlements: 'Pay off early', completion: 'Finish agreement' }[t]}</a>)}</nav>
    <details className="mb-5 rounded-lg border border-border p-3"><summary className="cursor-pointer">More options</summary><div className="mt-3 flex flex-wrap gap-4">{extraTabs.map(t => <a key={t} className="underline" href={`/rent-to-own/agreements/${a.id}?tab=${t}`}>{{ mileage: 'Mileage', downtime: 'Time off road', settlements: 'Pay off early', completion: 'Finish agreement' }[t]}</a>)}</div></details>
    <a className="mb-4 inline-block underline" href={`/rent-to-own/agreements/${a.id}/statement`}>Driver statement / print</a>

    {tab === 'completion' && <RtoCompletion agreement={a} admin={admin} />}
    {tab === 'overview' && a.status === 'DRAFT' && <a className="mb-4 block underline" href={`/rent-to-own/manage?agreementId=${a.id}`}>Continue guided setup</a>}
    {tab === 'overview' && <CarDetails vehicleId={a.vehicleId} admin={admin} rto />}
    {tab === 'mileage' && <MonthlyMileage vehicleId={a.vehicleId} rto />}
    <Metrics items={tab === 'overview' ? [
      ['Weekly rent', zar(a.weeklyAmount)], ['Deposit paid', zar(a.upfrontReceived)], ['Deposit left', zar(a.depositRemaining)], ['Due now', zar(summary.totalDue)],
    ] : tab === 'payments' ? [
      ['Weekly rent', zar(a.weeklyAmount)], ['Deposit paid', zar(a.upfrontReceived)], ['Other charges due', zar(a.chargeBalance)], ['Rent credit', zar(a.unallocatedRent)],
    ] : tab === 'service' ? [
      ['Service status', badgeLabel[serviceStatus.status]],
      ['Current odometer', `${a.vehicle.currentMileageKm.toLocaleString('en-ZA')} km`],
      ['Next service due', serviceStatus.nextSvcKm !== null ? `${serviceStatus.nextSvcKm.toLocaleString('en-ZA')} km` : 'Baseline needed'],
      ['Company service spend', zar(totalServiceCost)],
    ] : []} />
    {tab === 'service' && (
      <section className="mb-5 rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm text-ink-secondary">
        <p className="font-semibold text-ink">
          {serviceStatus.kmRemaining === null
            ? 'No completed service baseline recorded yet.'
            : serviceStatus.kmRemaining < 0
              ? `Service overdue by ${Math.abs(serviceStatus.kmRemaining).toLocaleString('en-ZA')} km (due at ${serviceStatus.nextSvcKm?.toLocaleString('en-ZA')} km).`
              : `${serviceStatus.kmRemaining.toLocaleString('en-ZA')} km remaining until next service at ${serviceStatus.nextSvcKm?.toLocaleString('en-ZA')} km.`}
        </p>
        <p className="mt-1 text-xs text-muted">
          Scheduled servicing is paid 100% by the company under Rent-to-Own terms and never creates a driver charge.
        </p>
      </section>
    )}
    {tab === 'overview' && <section className="mb-6 rounded-xl border border-border bg-card p-5"><h2 className="font-semibold">Your next steps</h2><p className="mt-2 text-sm text-muted">{a.driver.name} · {a.vehicleId} · {a.completedWeeks} of {a.weeks} weeks completed</p><ol className="mt-4 grid gap-4 sm:grid-cols-2">{[
      { title: '1. Set up', text: a.status === 'DRAFT' ? a.documents.some(document => document.kind === 'SIGNED_CONTRACT') ? 'Signed agreement uploaded. Start the agreement below.' : 'Signed agreement missing. Upload it in Agreement files, then start below.' : 'Car and driver linked. View the signed agreement.', links: [['documents', 'Agreement files']] },
      { title: '2. Record payments', text: 'When the driver pays, enter the rent and deposit together.', links: [['entries', 'Add payment'], ['payments', 'Payment history']] },
      { title: '3. Keep records', text: 'Add mileage, repairs and completed service costs.', links: [['mileage', 'Add mileage'], ['repairs', 'Repairs'], ['service', 'Service'], ['downtime', 'Time off road']] },
      { title: '4. Finish the agreement', text: a.status === 'COMPLETED' ? 'Agreement completed. Files and payment history remain available.' : 'Review payments and ownership paperwork before completing the agreement. Early payoff needs a review.', links: [['completion', 'Review final balance and files'], ['settlements', 'Pay off early']] },
    ].map(step => <li key={step.title} className="rounded-lg border border-border p-4"><h3 className="font-semibold">{step.title}</h3><p className="mt-2 text-sm text-muted">{step.text}</p><div className="mt-3 flex flex-wrap gap-2">{step.links.map(([key,label]) => <a key={label} className="rounded-lg border border-border px-3 py-2 text-sm hover:border-primary" href={`/rent-to-own/agreements/${a.id}?tab=${key}`}>{label}</a>)}</div></li>)}</ol></section>}
    {['overview','entries'].includes(tab) && <section className="mb-5 rounded-xl border border-border bg-card p-5" aria-label="Payment summary">
      <h2 className="text-lg font-semibold">Due now: {zar(summary.totalDue)}</h2>
      <p className="mt-2">Overdue {zar(summary.overdue)} + due today {zar(summary.dueToday)}</p>
      <p className="mt-2 text-sm text-muted">Later this week: {zar(summary.laterThisWeek)} (not included in due now). Weeks run Monday to Sunday.</p>
      <h3 className="mt-4 font-semibold">Deposit progress</h3><p>Paid {zar(a.upfrontReceived)} / {zar(a.upfrontRequired)} · Remaining {zar(a.depositRemaining)}</p>
      <progress className="mt-2 w-full" aria-label="Deposit paid" value={Number(a.upfrontReceived)} max={Number(a.upfrontRequired) || 1} />
      <p className="mt-2 text-sm">{deposit.payments ? `${deposit.payments} deposit contributions left. Up to R650 with each weekly payment; the last is ${zar(deposit.finalPayment)}. After that, pay rent only.` : 'Deposit paid in full. Weekly payments now cover rent only.'}</p>
      {tab === 'entries' && <p className="mt-3 text-sm">Only save money received. Choose how many unpaid weeks the payment covers.</p>}
    </section>}
    {tab === 'overview' && <section className="my-5 space-y-3"><h2 className="text-xl font-semibold">Follow-up notes</h2>
      {admin && <ActionForm successHref={`/rent-to-own/agreements/${a.id}?tab=overview`} title="Add follow-up" endpoint="/api/rent-to-own/follow-up" fixed={fixed} fields={[{ name:'note', label:'Note (for example: will pay Friday)' }, { name:'dueDate', label:'Follow-up date', type:'date' }]} description="A reminder only. This does not record a payment or change the due date." />}
      {followUps.filter(n => !n.done).map(n => <div key={n.id} className="rounded-lg border border-border p-4"><p className="break-words">{day(n.dueDate)} · {n.note}</p>{admin && <ActionForm successHref={`/rent-to-own/agreements/${a.id}?tab=overview`} title="Mark follow-up done" endpoint="/api/rent-to-own/close-follow-up" fixed={{...fixed, noteId:n.id}} fields={[]} />}</div>)}
      {!followUps.some(n => !n.done) && <p>No open follow-ups.</p>}
      <details><summary className="cursor-pointer">Completed follow-ups</summary>{followUps.filter(n => n.done).map(n => <p key={n.id}>{day(n.dueDate)} · {n.note}</p>)}</details>
    </section>}
    {tab === 'overview' && <details className="mb-5 rounded-lg border border-border p-4"><summary className="cursor-pointer font-semibold">Finish agreement checklist</summary>
      <p className="mt-3">{a.completedWeeks} weeks elapsed · {a.remainingWeeks} left · Expected final week {day(a.completionDate)}</p><p>Remaining rent {zar(a.scheduledBalance)} + deposit {zar(a.depositRemaining)} + other charges {zar(a.chargeBalance)} = {zar(balanceLeft)}. Includes future rent; this is not an early payoff quote.</p>
      <ul className="mt-3 list-disc pl-5"><li>{balanceLeft.eq(0) ? 'Paid: all scheduled amounts.' : 'Still needed: settle the remaining amounts.'}</li><li>{a.remainingWeeks === 0 ? 'All weeks have elapsed.' : 'Wait for all agreement weeks to finish.'}</li><li>{a.downtime.some(d => !d.endsAt) ? 'Close the open time-off-road record.' : 'No open time-off-road records.'}</li><li>Check and attach ownership paperwork under Files before changing the status to Completed.</li></ul>
    </details>}
    {tab === 'costs' && <RtoCosts agreement={a} />}
    {tab === 'payments' && <RtoPaymentHistory agreement={a} admin={admin} />}
    {admin && <div className="space-y-3">
      {action(a.status === 'DRAFT' ? 'Start agreement' : 'Change status', 'status', [{ name: 'status', label: 'New status', options: transitions[a.status].filter(value=>value!=='COMPLETED').map(value => ({ value, label: rtoStatusLabel[value] ?? value })) }, { name: 'reason', label: 'Reason' }])}
      {tab === 'entries' && Number(a.depositRemaining) > 0 && <ActionForm title="Pay deposit upfront" endpoint="/api/rent-to-own/payments" fixed={{...fixed,kind:'UPFRONT'}} fields={[date,{name:'amount',label:'Deposit received (R)',value:a.depositRemaining},{name:'reference',label:'Payment reference'}]} description="Record the deposit only after receiving it. Any deposit paid here reduces the remaining weekly contributions." />}
      {tab === 'entries' && (['ACTIVE','SUSPENDED','IN_DEFAULT'].includes(a.status) ? <WeeklyPaymentForm agreementId={a.id} unpaid={a.installments.filter(i => Number(i.balance) + Number(i.depositBalance) > 0).map(i => ({ rent: i.balance, deposit: i.depositBalance, sequence: i.sequence, dueDate: day(i.effectiveDueDate) }))} /> : <p>Start the agreement before adding weekly payments.</p>)}
      {tab === 'payments' && <details className="rounded-lg border border-border p-3"><summary className="cursor-pointer">More payment options</summary>
      {action('Other payment', 'payments', [date, { name: 'amount', label: 'Amount (R)' }, { name: 'kind', label: 'For', options: [{ value: 'CHARGE', label: 'Repair or other charge' }, { value: 'UPFRONT', label: 'Deposit only' }, { value: 'RENT', label: 'Rent only (correction)' }] }, { name: 'reference', label: 'Reference' }], 'For a separate charge or a correction. Use Add payment for the usual weekly payment.')}
      {action('Add other charge', 'charges', [date, { name: 'kind', label: 'Charge type', options: [{ value: 'OWNERSHIP_TRANSFER', label: 'Driver-paid ownership transfer costs' }, { value: 'APPROVED_ADJUSTMENT', label: 'Contractually reviewed adjustment' }] }, { name: 'amount', label: 'Approved amount (R)' }, { name: 'description', label: 'Description and contractual approval basis' }, { name: 'reference', label: 'Unique charge reference' }], 'Do not add insurance premiums already included in rent. Insurance claim excesses use the qualifying repair workflow and net 50/50 split.')}
      {action('Change a week’s rent', 'adjust-installment', [{ name: 'installmentId', label: 'Instalment', options: a.installments.map(i => ({ value: i.id, label: `Week ${i.sequence} · ${zar(i.amount)}` })) }, { name: 'revisedAmount', label: 'New rent amount (R)' }, { name: 'reason', label: 'Reason and approval' }], 'Changes the specified obligation with an audit trail. Signed standard terms remain unchanged. Payments must be reconciled before reducing an obligation below its allocation.')}
      </details>}
      {action('Record mileage', 'mileage', [date, { name: 'odometerKm', label: 'Odometer reading (km)', type: 'number' }, { name: 'readingType', label: 'Reading interpretation', value: 'LIFETIME', options: [{ value: 'LIFETIME', label: 'Lifetime odometer' }, { value: 'DISPLAYED', label: 'Displayed meter (apply registered offset)' }] }, { name: 'source', label: 'Reading source', value: 'Odometer photograph' }], 'The first reading is a baseline. Over 2,000 km in a week warns you; over 8,000 km in a calendar month gives a stronger alert. No automatic charge. Record month-end readings to separate months.')}
      {action('Check missed mileage readings', 'reconcile-mileage', [{ name: 'startEntryId', label: 'Opening reading', options: a.mileage.map(m => ({ value: m.id, label: `${day(m.date)} · ${m.odometerKm} km` })) }, { name: 'endEntryId', label: 'Closing reading', options: a.mileage.map(m => ({ value: m.id, label: `${day(m.date)} · ${m.odometerKm} km` })) }, { name: 'weeklyDistances', label: 'Verified distance per seven-day week (comma separated)', help: 'Example: 1800, 2300. Weekly warnings can be balanced within the same calendar month.' }, { name: 'evidence', label: 'Evidence and review basis' }], 'Choose a whole-week range with no previously recorded weeks. Weekly distances must sum exactly to the odometer movement. Add a boundary reading to close a partial week.')}
      {tab === 'mileage' && <ActionForm title="New odometer" endpoint="/api/rent-to-own/meter-replacement" fixed={{ vehicleId: a.vehicleId }} fields={[{ name: 'effectiveDate', label: 'Replacement date', type: 'date' }, { name: 'lifetimeKm', label: 'Verified lifetime distance at replacement (km)', type: 'number' }, { name: 'displayedKm', label: 'New meter display (km)', type: 'number' }, { name: 'reason', label: 'Workshop / replacement evidence' }]} description="Preserves lifetime mileage and records the offset for future displayed-meter readings. Existing readings and charges remain intact." />}
      {action('Add repair cost', 'manual-repair', [date, { name: 'kind', label: 'Repair type', value: 'Repairs' }, { name: 'description', label: 'What was repaired?' }, { name: 'workshop', label: 'Workshop' }, { name: 'invoiceAmount', label: 'Final invoice (R)' }, { name: 'recoveryAmount', label: 'Insurance / third-party recovery (R)', value: '0' }], 'This creates a driver charge for half of the invoice after insurance recovery. The company pays the other half. Record the driver’s payment separately under Payment history → More payment options.')}
      {tab === 'costs' && <ActionForm successHref={`/rent-to-own/agreements/${a.id}?tab=costs`} title="Record driver cost payment" endpoint="/api/rent-to-own/payments" fixed={{...fixed,kind:'CHARGE'}} fields={[date,{name:'amount',label:'Amount received (R)'},{name:'reference',label:'Reference'}]} description="Pays the oldest unpaid extra charges first. Record only money received." />}
      {tab === 'costs' && <details className="rounded-xl border border-border p-4"><summary className="cursor-pointer font-semibold">Quotes and approvals</summary>
      {action('Add repair quote', 'repair-quotation', [date, { name: 'kind', label: 'Repair type' }, { name: 'description', label: 'Work description' }, { name: 'workshop', label: 'Workshop' }, { name: 'quotation', label: 'Quotation total (R)' }], 'A quotation does not create a driver charge. Approve the budget and record the final invoice separately.')}
      {action('Approve repair cost', 'repair-approval', [{ name: 'repairId', label: 'Quotation / approved repair', options: a.repairs.filter(r => ['QUOTED','APPROVED'].includes(r.status)).map(r => ({ value: r.id, label: `${day(r.quotedDate ?? r.date)} · ${r.description}` })) }, { name: 'approvedAmount', label: 'Approved maximum (R)' }, { name: 'reason', label: 'Approval basis' }])}
      {action('Add repair invoice', 'repair-invoice', [{ name: 'repairId', label: 'Approved repair', options: a.repairs.filter(r => r.status === 'APPROVED').map(r => ({ value: r.id, label: `${r.description} · ${zar(r.approvedAmount)}` })) }, date, { name: 'invoiceAmount', label: 'Final invoice (R)' }, { name: 'recoveryAmount', label: 'Insurance / third-party recovery (R)', value: '0' }])}
      </details>}
      {action('Company payment', 'repair-paid', [{ name: 'repairId', label: 'Unpaid invoiced repair', options: a.repairs.filter(r => r.status === 'INVOICED').map(r => ({ value: r.id, label: `${r.description} · company ${zar(r.companyAmount)}` })) }, date, { name: 'reference', label: 'Payment reference / evidence' }], 'Confirms payment of the company contribution. Driver contributions are settled separately through charge payments.')}
      {action('Add service cost', 'services', [date, { name: 'odometerKm', label: 'Service odometer (km)', type: 'number' }, { name: 'intervalKm', label: 'Next service interval (km)', type: 'number', value: 15000 }, { name: 'workshop', label: 'Workshop' }, { name: 'description', label: 'Work completed' }, { name: 'cost', label: 'Company-paid cost (R)' }], 'The company pays the full service cost. This does not charge the driver or record a payment from them.')}
      {action('Plan scheduled service', 'plan-service', [date, { name: 'targetMileageKm', label: 'Target service mileage (km)', type: 'number' }, { name: 'intervalKm', label: 'Service interval (km)', type: 'number', value: 15000 }, { name: 'workshop', label: 'Workshop' }, { name: 'description', label: 'Planned work' }], 'Planned work creates a reminder, not an expense or an actual odometer reading.')}
      {a.services.some(s => s.status === 'PLANNED') && action('Complete planned service', 'complete-service', [{ name: 'serviceId', label: 'Planned service', options: a.services.filter(s => s.status === 'PLANNED').map(s => ({ value: s.id, label: `${day(s.plannedDate)} · ${s.description}` })) }, date, { name: 'odometerKm', label: 'Actual lifetime odometer (km)', type: 'number' }, { name: 'cost', label: 'Actual company cost (R)' }])}
      {action('Approve rent-suspended downtime', 'downtime', [{ name: 'startsAt', label: 'Start date/time (your local timezone)', type: 'datetime-local' }, { name: 'endsAt', label: 'End date/time', type: 'datetime-local', optional: true }, { name: 'replacementVehicleId', label: 'Replacement vehicle', optional: true, options: replacements.map(v => ({ value: v.id, label: `${v.id} · ${v.registration}` })) }, { name: 'reason', label: 'Reason and suspension approval' }], 'Qualifying downtime pauses the chargeable clock, including partial days, and extends completion. A replacement is reserved until downtime closes; rent suspension remains in effect. Leave end blank while the contracted vehicle is unavailable.')}
      {action('Close downtime', 'close-downtime', [{ name: 'downtimeId', label: 'Open downtime', options: a.downtime.filter(d => !d.endsAt).map(d => ({ value: d.id, label: `${day(d.startsAt)} · ${d.reason}` })) }, { name: 'endsAt', label: 'Available again at', type: 'datetime-local' }])}
      {action('Correct closed downtime', 'correct-downtime', [{ name: 'downtimeId', label: 'Closed interval', options: a.downtime.filter(d => d.endsAt).map(d => ({ value: d.id, label: `${day(d.startsAt)} – ${day(d.endsAt)}` })) }, { name: 'startsAt', label: 'Corrected start', type: 'datetime-local' }, { name: 'endsAt', label: 'Corrected end', type: 'datetime-local' }, { name: 'reason', label: 'Documented correction reason' }], 'Recalculates effective due dates atomically and retains before/after dates in audit history. Overlapping suspensions and replacement reservations are rejected.')}
      {action('Request early payoff', 'settlement', [{ name: 'approvedAmount', label: 'Agreed payoff amount (R)', optional: true }, { name: 'legalBasis', label: 'Reason and approval', optional: true }], 'Leave the amount blank to request review. This records a review only; it does not settle the agreement or transfer ownership.')}
      {tab === 'documents' && <DocumentForm scope="RTO" recordId={a.id} />}
      {action('Fix last mileage reading', 'correct-mileage', [{ name: 'entryId', label: 'Latest reading', options: a.mileage.slice(0, 1).map(m => ({ value: m.id, label: `${day(m.date)} · ${m.odometerKm} km` })) }, { name: 'odometerKm', label: 'Corrected lifetime odometer (km)', type: 'number' }, { name: 'reason', label: 'Reason' }], 'Retains the original value in the audit history and reconciles the associated mileage charge. Attach supporting evidence. Historical and meter-replacement cases need a separate review.')}
    </div>}
    {tab === 'documents' && <><h2 className="mt-8 text-xl font-semibold">Documents</h2><DataTable headers={['Title', 'Category', 'Added']} rows={a.documents.map(d => [<a key={d.id} className="underline" href={`/api/private-documents?scope=RTO&id=${d.id}`}>{d.title}</a>, d.kind, day(d.createdAt)])} /></>}
    {tab === 'payments' && <><details className="my-6"><summary className="cursor-pointer text-xl font-semibold">Weekly payments ({a.installments.length})</summary><DataTable headers={['Week', 'Due date', 'Rent', 'Deposit', 'Left to pay', 'Status']} rows={a.installments.map(i => [i.sequence, day(i.effectiveDueDate), zar(i.amount), zar(i.depositAmount), zar(Number(i.balance) + Number(i.depositBalance)), Number(i.balance) + Number(i.depositBalance) === 0 ? 'Paid' : i.effectiveDueDate < today ? 'Late' : +i.effectiveDueDate < +today + 86400000 ? 'Due today' : 'Not due yet'])} /></details></>}
    {tab === 'payments' && <><h2 className="mt-8 text-xl font-semibold">Other costs</h2><DataTable headers={['Date', 'Kind', 'Description', 'Amount', 'Outstanding']} rows={a.charges.map(c => [day(c.date), c.kind, c.description, zar(c.amount), zar(installmentBalance(c.amount, c.allocations))])} /></>}
    {tab === 'mileage' && <><h2 className="mt-8 text-xl font-semibold">Mileage readings</h2><DataTable headers={['Date', 'Lifetime km', 'Displayed km', 'Distance since prior reading', 'Review', 'Source']} rows={a.mileage.map(m => [day(m.date), m.odometerKm, m.displayedKm ?? 'Lifetime input', m.distanceKm, m.reviewRequired ? 'Weekly reconciliation required' : 'Recorded / reviewed', m.source])} /></>}
    {tab === 'mileage' && <><h3 className="font-semibold">Verified seven-day mileage periods</h3><DataTable headers={['From', 'To', 'Distance km', 'Excess km', 'Evidence']} rows={a.mileagePeriods.map(p => [day(p.startsAt), day(p.endsAt), p.distanceKm, p.excessKm, p.evidence])} /></>}
    {tab === 'mileage' && <><h3 className="font-semibold">Meter replacement history</h3><DataTable headers={['Effective date', 'Lifetime km', 'New display km', 'Offset km', 'Reason']} rows={a.vehicle.odometerEvents.map(e => [day(e.effectiveDate), e.lifetimeKm, e.displayedKm, e.offsetKm, e.reason])} /></>}
    {(tab === 'costs' || tab === 'service') && <><h2 className="mt-8 text-xl font-semibold">Recorded &amp; planned services</h2><DataTable headers={['Date', 'Workshop', 'Work', 'Status', 'Actual / target km', 'Next service due', 'Company cost']} empty="No service records yet." rows={a.services.map(s => [day(s.date), s.workshop, s.description, s.status, s.status === 'PLANNED' ? (s.targetMileageKm != null ? `${s.targetMileageKm.toLocaleString('en-ZA')} km` : '—') : `${s.odometerKm.toLocaleString('en-ZA')} km`, s.status === 'COMPLETED' ? `${(s.odometerKm + s.intervalKm).toLocaleString('en-ZA')} km` : 'After completion', s.status === 'COMPLETED' ? zar(s.cost) : 'Not yet incurred'])} /></>}
    {tab === 'downtime' && <><h2 className="mt-8 text-xl font-semibold">Downtime</h2><DataTable headers={['Start', 'End', 'Reason', 'Replacement', 'Approved by']} rows={a.downtime.map(d => [d.startsAt.toISOString(), d.endsAt?.toISOString() ?? 'Currently unavailable', d.reason, d.replacementVehicleId ?? 'None', d.approvedBy])} /></>}
    {tab === 'settlements' && <><h2 className="mt-8 text-xl font-semibold">Early payoff requests</h2><DataTable headers={['Date', 'Estimated amount', 'Approved amount', 'Status', 'Legal basis']} rows={a.settlements.map(s => [day(s.createdAt), zar(s.indicativeAmount), s.approvedAmount ? zar(s.approvedAmount) : 'Pending review', s.status, s.legalBasis])} /></>}
    {tab === 'overview' && <RtoTimeline agreement={a} />}
    {tab === 'overview' && <><details className="my-6"><summary className="cursor-pointer text-xl font-semibold">Who changed what</summary><DataTable headers={['When', 'Action', 'Actor', 'Details']} rows={a.auditHistory.map(e => [e.createdAt.toISOString(), e.action, e.actor, JSON.stringify(e.detail)])} /></details></>}
  </>;
}
