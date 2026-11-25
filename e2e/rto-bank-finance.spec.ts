import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { login } from './helpers';
import { prisma } from '../lib/db/client';
test('RTO setup, payment allocation, private bank records and responsive dashboard', async ({ page }) => {
  await login(page);
  await prisma.vehicle.create({ data: { id: 'CR77', make: 'Suzuki', model: 'S-Presso', registration: 'TEST-RTO-77', transmission: 'Manual', purchaseDate: new Date('2025-01-01'), purchasePriceCents: 10000000, mileageAtPurchaseKm: 10000, currentMileageKm: 10000, assignments: { create: { module: 'NORMAL_RENTAL', startsAt: new Date('2025-01-01') } } } });
  const post = async (path: string, data: unknown) => { const response = await page.request.post(path, { data }); expect(response.ok(), await response.text()).toBeTruthy(); return (await response.json()).result; };
  const driver = await post('/api/rent-to-own/drivers', { name: 'Browser test driver', phone: '000', licenceReference: 'TEST' });
  await post('/api/rent-to-own/transfer', { vehicleId: 'CR77', toModule: 'RENT_TO_OWN', effectiveAt: '2025-02-01', odometerKm: 10000, condition: 'Good', resolution: 'Hire resolved' });
  const agreement = await post('/api/rent-to-own/agreements', { number: 'BROWSER-RTO-77', vehicleId: 'CR77', driverId: driver.id, modelYear: 2025, startDate: '2025-02-01', weeklyAmount: '2850' });
  await page.goto(`/rent-to-own/agreements/${agreement.id}?tab=documents`);
  await expect(page.getByRole('heading', { name: 'BROWSER-RTO-77' })).toBeVisible();
  await expect(page.getByLabel('File', { exact: true })).toHaveCount(1);
  await page.getByLabel('File', { exact: true }).setInputFiles({ name: 'signed.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nSynthetic signed document') });
  await page.getByRole('button', { name: 'Attach document', exact: true }).click();
  await expect(page.getByText('Document attached.', { exact: true })).toBeVisible();
  await post('/api/rent-to-own/payments', { agreementId: agreement.id, date: '2025-02-01', amount: '8000', kind: 'UPFRONT', reference: 'browser-upfront', method: 'EFT', idempotencyKey: randomUUID() });
  await post('/api/rent-to-own/status', { agreementId: agreement.id, status: 'ACTIVE', reason: 'Signed approved contract' });
  await post('/api/rent-to-own/payments', { agreementId: agreement.id, date: '2025-02-08', amount: '2850', kind: 'RENT', reference: 'browser-rent', method: 'EFT', idempotencyKey: randomUUID() });
  await page.goto('/rent-to-own?from=2025-02-01&to=2025-02-28');
  await expect(page.getByRole('link', { name: /CR77 · TEST-RTO-77/ })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => {
    if (document.documentElement.scrollWidth <= window.innerWidth) return [];
    return Array.from(document.querySelectorAll('section,form,nav,main,div'))
      .filter(e => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.overflow-x-auto'))
      .slice(0, 12).map(e => `${e.tagName}.${e.className}: ${e.getBoundingClientRect().width}/${e.getBoundingClientRect().right}`);
  })).toEqual([]);
  const finance = await post('/api/bank-finance/agreements', { vehicleId: 'CR77', bank: 'Private Test Bank', reference: 'PRIVATE-77', startDate: '2025-01-01', firstDueDate: '2025-02-01', originalPrincipal: '100000', monthlyAmount: '2500', termMonths: 60, maturityDate: '2030-01-01' });
  await page.goto(`/bank-finance/${finance.id}`);
  await expect(page.getByText('Not Yet Verified', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'CR77 · Private Test Bank' })).toBeVisible();
  const exportResponse = await page.request.get(`/api/bank-finance/export?id=${finance.id}`); expect(exportResponse.status()).toBe(200);
});
test('manager sessions cannot read or write private bank finance', async ({ page }) => {
  await prisma.vehicle.update({ where: { id: 'CR77' }, data: { financeBank: 'SECRET LEGACY BANK', financePolicyNumber: 'HIDDEN-REFERENCE-77', targetEmiCents: 450000, emiMonthsTotal: 60 } });
  const email = 'rto-manager@test.invalid'; const password = 'Synthetic-password-77!';
  await prisma.staffAccount.create({ data: { email, name: 'RTO test manager', passwordHash: await bcrypt.hash(password, 10), status: 'ACTIVE' } });
  await page.goto('/login'); await page.getByLabel('Username', { exact: true }).fill(email); await page.getByLabel('Password', { exact: true }).fill(password); await page.getByRole('button', { name: 'Sign In', exact: true }).click(); await expect(page).toHaveURL(/\/$/);
  expect((await page.request.get('/api/bank-finance/export?id=unknown')).status()).toBe(403);
  expect((await page.request.post('/api/bank-finance/payments', { data: {} })).status()).toBe(403);
  expect((await page.request.get('/api/private-documents?scope=BANK&id=unknown')).status()).toBe(403);
  const detail = await page.request.get('/api/vehicles/CR77'); expect(await detail.text()).not.toContain('HIDDEN-REFERENCE-77'); expect((await detail.json()).vehicle.targetEmiCents).toBe(0);
  const listing = await page.request.get('/api/vehicles'); expect(await listing.text()).not.toContain('SECRET LEGACY BANK');
  expect((await page.request.patch('/api/vehicles/CR77', { data: { financePolicyNumber: 'unauthorised' } })).status()).toBe(403);
  expect((await page.request.patch('/api/vehicles/CR77', { data: { registration: 'REQUESTED-CHANGE' } })).status()).toBe(202);
  await page.goto('/approvals'); await expect(page.getByText('HIDDEN-REFERENCE-77', { exact: false })).toHaveCount(0);
  await page.goto('/vehicles/CR77/edit'); await expect(page.locator('#financePolicyNumber')).toHaveCount(0); await expect(page.locator('body')).not.toContainText('HIDDEN-REFERENCE-77');
  await page.goto('/rent-to-own'); await expect(page.getByRole('heading', { name: 'Rent-to-Own', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Private Bank Finance', exact: true })).toHaveCount(0);
});


test('business switcher separates navigation, registers and normal vehicle lists', async ({ page }) => {
  await login(page);
  await page.goto('/rent-to-own');
  const switcher = page.getByRole('navigation', { name: 'Business systems' });
  await expect(switcher.getByRole('link', { name: 'Rent-to-Own', exact: true })).toHaveAttribute('aria-current', 'true');
  const sidebar = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(sidebar.getByRole('link', { name: 'Transactions', exact: true })).toHaveCount(0);
  await expect(sidebar.getByRole('link', { name: 'Scheduled Servicing', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Vehicles & drivers', exact: true })).toBeVisible();
  for (const [section, title] of [['vehicles', 'Vehicles'], ['agreements', 'Drivers'], ['payments', 'Payments'], ['mileage', 'Mileage'], ['repairs', 'Repairs'], ['service', 'Scheduled Servicing'], ['downtime', 'Time off road'], ['documents', 'Files'], ['settlements', 'Pay off early'], ['alerts', 'Alerts'], ['reports', 'Reports']]) {
    await page.goto(`/rent-to-own/${section}`);
    await expect(page.getByRole('heading', { name: `Rent-to-Own · ${title}`, exact: true })).toBeVisible();
  }
  await page.goto('/rent-to-own/repairs');
  await page.getByRole('combobox', { name: /^Choose a car/ }).selectOption({ label: 'CR77 · BROWSER-RTO-77' });
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/rent-to-own\/agreements\/[^?]+\?tab=repairs$/, { timeout: 30000 });
  await page.locator('summary:visible').filter({ hasText: /^Quotes and approvals$/ }).click();
  await expect(page.locator('summary:visible').filter({ hasText: /^Add repair quote$/ })).toBeVisible();
  await expect(page.getByText('Record payment', { exact: true })).toHaveCount(0);
  await switcher.getByRole('link', { name: 'Normal Rental', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(sidebar.getByRole('link', { name: 'Transactions', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Payments', exact: true })).toHaveCount(0);
  const normal = await page.request.get('/api/vehicles');
  expect((await normal.json()).vehicles.some((v: { vehicle: { id: string } }) => v.vehicle.id === 'CR77')).toBe(false);
  await page.setViewportSize({ width: 390, height: 844 });
  await switcher.getByRole('link', { name: 'Rent-to-Own', exact: true }).click();
  await page.getByRole('navigation', { name: 'Quick navigation' }).getByRole('link', { name: 'Payments', exact: true }).click();
  await expect(page).toHaveURL(/\/rent-to-own\/payments$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});


test('add car is available in RTO vehicles and manual entries include completed services', async ({ page }) => {
  await login(page);
  await page.goto('/rent-to-own/vehicles');
  await page.getByRole('button', { name: 'Add vehicle', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Add Rent-to-Own vehicle' })).toBeVisible();
  await page.getByLabel('Vehicle ID (for example RT01)', { exact: true }).fill('RT91');
  await page.getByLabel('Registration', { exact: true }).fill('MANUAL-TEST-91');
  await page.getByRole('combobox', { name: /^Transmission/ }).selectOption('Manual');
  await page.getByLabel('Purchase date', { exact: true }).fill('2025-01-01');
  await page.getByLabel('Purchase price (R)', { exact: true }).fill('100000');
  await page.getByLabel('Mileage at purchase (km)', { exact: true }).fill('1000');
  await page.getByLabel('Current lifetime mileage (km)', { exact: true }).fill('1000');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/rent-to-own\/vehicles$/);
  await expect(page.getByRole('cell', { name: 'MANUAL-TEST-91', exact: true })).toBeVisible();
  await page.goto('/rent-to-own/payments');
  await page.getByRole('combobox', { name: /^Choose a car/ }).selectOption({ label: 'CR77 · BROWSER-RTO-77' });
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/tab=entries$/);
  await expect(page.locator('summary:visible').filter({ hasText: /^Add service cost$/ })).toBeVisible();
  await expect(page.locator('summary:visible').filter({ hasText: /^Add repair cost$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save payment', exact: true })).toBeVisible();
  await expect(page.locator('summary:visible').filter({ hasText: /^Plan scheduled service$/ })).toHaveCount(0);
});


test('weekly payment form saves rent and a 650 deposit together without upfront payment', async ({ page }) => {
  await login(page);
  const post = async (path: string, data: unknown) => { const response = await page.request.post(path, { data }); expect(response.ok(), await response.text()).toBeTruthy(); return (await response.json()).result; };
  await post('/api/rent-to-own/vehicles', { id: 'RT92', make: 'Suzuki', model: 'S-Presso', registration: 'DEPOSIT-92', transmission: 'Manual', purchaseDate: '2025-01-01', purchasePrice: '100000', mileageAtPurchaseKm: 0, currentMileageKm: 0 });
  const driver = await post('/api/rent-to-own/drivers', { name: 'Weekly deposit driver', phone: '000', licenceReference: 'TEST' });
  const a = await post('/api/rent-to-own/agreements', { number: 'WEEKLY-92', vehicleId: 'RT92', driverId: driver.id, modelYear: 2025, startDate: '2025-01-01', weeklyAmount: '2850' });
  await prisma.rtoDocument.create({ data: { agreementId: a.id, title: 'Test signed agreement', kind: 'SIGNED_CONTRACT', mimeType: 'application/pdf', content: Buffer.from('%PDF-test'), actor: 'test' } });
  await post('/api/rent-to-own/status', { agreementId: a.id, status: 'ACTIVE', reason: 'Signed agreement' });
  await page.goto('/rent-to-own/vehicles/RT92/details');
  await page.locator('summary:visible').filter({ hasText: /^Edit car details$/ }).click();
  await page.getByLabel('Model year', { exact: true }).filter({ visible: true }).fill('2025');
  await page.getByRole('textbox', { name: 'Manager handling this car', exact: true }).fill('Manager A');
  await page.getByRole('textbox', { name: 'Company the car was bought under', exact: true }).fill('Test Company');
  await page.getByRole('textbox', { name: 'Fidelity monthly cost (R)', exact: true }).fill('225');
  await page.getByRole('button', { name: 'Edit car details', exact: true }).click();
  await expect(page.getByText('Manager: Manager A · Bought under: Test Company', { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Car details · 2025', exact: true })).toBeVisible();
  await page.goto(`/rent-to-own/agreements/${a.id}?tab=entries`);
  const form = page.getByRole('form', { name: 'Add weekly payment' });
  await expect(form.getByLabel('Amount received (R)', { exact: true })).toHaveValue('3500.00');
  await form.getByRole('combobox', { name: /Weeks paid/ }).selectOption('2');
  await expect(form.getByLabel('Amount received (R)', { exact: true })).toHaveValue('7000.00');
  await form.getByLabel('Date paid', { exact: true }).fill('2025-02-01');
  await form.getByLabel('Payment reference', { exact: true }).fill('WEEKLY-92-RECEIPT');
  await form.getByRole('button', { name: 'Save payment', exact: true }).click();
  await expect(form.getByText(/^Payment saved\. Weeks 1, 2\./)).toBeVisible();
  const receipt = await prisma.rtoPayment.findFirstOrThrow({ where: { agreementId: a.id, reference: 'WEEKLY-92-RECEIPT' } });
  expect(receipt.depositAmount.toFixed(2)).toBe('1300.00'); expect(receipt.amount.toFixed(2)).toBe('7000.00');
  const sections = page.getByRole('navigation', { name: 'Agreement sections' });
  for (let visit = 0; visit < 2; visit++) {
    await sections.getByRole('link', { name: 'Payment history', exact: true }).click();
    await expect(page).toHaveURL(/tab=payments$/);
    await expect(page.getByRole('heading', { name: 'Payment history', exact: true })).toBeVisible();
    await expect(page.getByRole('article', { name: 'Payment WEEKLY-92-RECEIPT', exact: true })).toBeVisible();
    await sections.getByRole('link', { name: 'Add payment', exact: true }).click();
    await expect(page).toHaveURL(/tab=entries$/);
    await expect(form.getByRole('button', { name: 'Save payment', exact: true })).toBeVisible();
  }
  await sections.getByRole('link', { name: 'Summary', exact: true }).click();
  await page.locator('summary:visible').filter({ hasText: /^Add follow-up$/ }).click();
  await page.getByRole('textbox', { name: 'Note (for example: will pay Friday)', exact: true }).fill('Will pay Friday');
  await page.getByLabel('Follow-up date', { exact: true }).filter({ visible: true }).fill('2025-02-01');
  await page.getByRole('button', { name: 'Add follow-up', exact: true }).click();
  await expect(page.getByText('2025-02-01 · Will pay Friday', { exact: true }).filter({ visible: true })).toBeVisible();
  await page.goto('/rent-to-own?view=attention');
  await expect(page.getByRole('article').filter({ hasText: 'Weekly deposit driver' })).toContainText('Follow-up due');
  await page.goto(`/rent-to-own/agreements/${a.id}?tab=overview`);
  await page.locator('summary:visible').filter({ hasText: /^Mark follow-up done$/ }).click();
  await page.getByRole('button', { name: 'Mark follow-up done', exact: true }).click();
  await expect(page.getByText('No open follow-ups.', { exact: true }).filter({ visible: true })).toBeVisible();
  await page.getByRole('link', { name: 'Driver statement / print', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Nita Travels · Driver statement', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'WEEKLY-92-RECEIPT', exact: true })).toBeVisible();
  await expect(page.getByText('Will pay Friday', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Print / save PDF', exact: true })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('heading', { name: 'Nita Travels · Driver statement', exact: true })).toBeVisible();
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto(`/rent-to-own/agreements/${a.id}/statement?payment=${receipt.id}`);
  await expect(page.getByRole('heading', { name: 'Nita Travels · Payment receipt', exact: true })).toBeVisible();
  await page.goto(`/rent-to-own/agreements/${a.id}?tab=entries`);
  await page.getByRole('link', { name: 'Back to drivers', exact: true }).click();
  await page.getByRole('navigation', { name: 'Payment filters' }).getByRole('link', { name: 'Overdue', exact: true }).click();
  const card = page.getByRole('article').filter({ hasText: 'Weekly deposit driver' });
  await expect(card.getByRole('link', { name: /Add payment for/ })).toBeVisible();
  await card.locator('summary').click();
  await expect(card).toContainText('Deposit left');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});


test('guided setup, repair balances and mobile receipt reversal', async ({ page }) => {
  await login(page);
  const post = async (path: string, data: unknown) => { const r = await page.request.post(path, { data }); expect(r.ok(), await r.text()).toBeTruthy(); return (await r.json()).result; };
  await post('/api/rent-to-own/vehicles', { id: 'RT93', make: 'Suzuki', model: 'S-Presso', registration: 'GUIDED-93', transmission: 'Manual', purchaseDate: '2025-01-01', purchasePrice: '100000', mileageAtPurchaseKm: 0, currentMileageKm: 0 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/rent-to-own/manage');
  await page.getByRole('combobox', { name: 'RTO car', exact: true }).filter({ visible: true }).selectOption('RT93');
  await page.getByRole('button', { name: 'Continue to driver', exact: true }).click();
  await page.locator('summary:visible').filter({ hasText: /^Add driver$/ }).click();
  await page.getByLabel('Full name', { exact: true }).filter({ visible: true }).fill('Guided test driver');
  await page.getByLabel('Phone', { exact: true }).filter({ visible: true }).fill('000');
  await page.getByLabel('Driving licence reference', { exact: true }).filter({ visible: true }).fill('TEST');
  await page.getByRole('button', { name: 'Add driver', exact: true }).click();
  await page.getByLabel('Agreement number', { exact: true }).filter({ visible: true }).fill('GUIDED-93');
  await page.getByLabel('Start date', { exact: true }).filter({ visible: true }).fill('2025-01-01');
  await page.getByRole('button', { name: 'Save agreement', exact: true }).click();
  await expect(page.getByRole('heading', { name: '4. Attach the signed agreement' })).toBeVisible();
  await page.getByLabel('File', { exact: true }).filter({ visible: true }).setInputFiles({ name: 'signed-test.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test signed contract') });
  await page.getByRole('button', { name: 'Attach document', exact: true }).click();
  await expect(page.getByRole('heading', { name: '5. Review and start' })).toBeVisible();
  await page.getByRole('button', { name: 'Start agreement', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Agreement sections' })).toBeVisible();
  const a = await prisma.rtoAgreement.findUniqueOrThrow({ where: { number: 'GUIDED-93' } });
  for (const section of ['vehicles', 'agreements', 'payments', 'mileage', 'repairs', 'documents', 'reports', 'alerts', 'manage']) {
    await page.goto(`/rent-to-own/${section}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), section).toBe(true);
  }

  await post('/api/rent-to-own/manual-repair', { agreementId: a.id, date: '2025-02-01', kind: 'Repair', description: 'Guided repair bill', workshop: 'Test workshop', invoiceAmount: '1000', recoveryAmount: '200' });
  await page.goto(`/rent-to-own/agreements/${a.id}?tab=costs`);
  const repair = page.getByRole('article').filter({ hasText: 'Guided repair bill' });
  await expect(repair).toContainText('Driver still owes');
  await expect(repair).toContainText('400');
  await post('/api/rent-to-own/payments', { agreementId: a.id, date: '2025-02-02', kind: 'CHARGE', amount: '400', reference: 'GUIDED-COST-93', method: 'EFT', idempotencyKey: crypto.randomUUID() });
  await page.goto(`/rent-to-own/agreements/${a.id}?tab=payments`);
  const receipt = page.getByRole('article', { name: 'Payment GUIDED-COST-93', exact: true });
  await expect(receipt.getByRole('link', { name: 'View receipt' })).toBeVisible();
  await receipt.locator('summary').click();
  await expect(receipt).toContainText('extra charges increase by');
  await receipt.getByLabel('Reason', { exact: true }).fill('Wrong bank receipt');
  await receipt.getByRole('button', { name: 'Undo payment', exact: true }).click();
  await expect(receipt).toContainText('Wrong bank receipt');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const charge = await prisma.rtoCharge.findFirstOrThrow({ where: { agreementId: a.id } });
  expect(charge.amount.toFixed(2)).toBe('400.00');
  await page.goto(`/rent-to-own/agreements/${a.id}?tab=completion`);
  await expect(page.getByRole('heading', { name: 'Finish agreement', exact: true })).toBeVisible();
  await expect(page.getByText('Needs attention: All scheduled rent paid', { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Complete agreement', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
