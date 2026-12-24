import { expect, test, type Page } from '@playwright/test';

const monthNames = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

async function enterDemo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /modo demo|modo preview/i }).click();
  await expect(page.getByRole('heading', { name: 'Resumen del mes' })).toBeVisible();
}

async function goTo(page: Page, section: 'Inicio' | 'Sueldo' | 'Pagos') {
  await page.getByRole('button', { name: section, exact: true }).click();
}

test('loads and saves daily hours in the salary sheet', async ({ page }) => {
  await enterDemo(page);
  await goTo(page, 'Sueldo');
  await expect(page.getByRole('heading', { name: 'Sueldo y trabajos' })).toBeVisible();

  await page.getByText('15', { exact: true }).first().click();
  await expect(page.getByText('Día 15 de', { exact: false })).toBeVisible();

  const timeInputs = page.locator('input[type="time"]');
  await timeInputs.nth(0).fill('08:00');
  await timeInputs.nth(1).fill('16:30');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();

  await expect(page.getByText('8.5h', { exact: true })).toBeVisible();
});

test('switches between biweekly and monthly billing', async ({ page }) => {
  await enterDemo(page);
  await goTo(page, 'Sueldo');

  await expect(page.getByText('1ª Quincena (1–15)', { exact: true })).toBeVisible();
  await expect(page.getByText('2ª Quincena (16–fin)', { exact: true })).toBeVisible();
  await expect(page.getByText('Total a facturar').first()).toBeVisible();

  await page.getByRole('button', { name: 'Configurar', exact: true }).click();
  const settings = page.locator('.fixed.inset-0').filter({ hasText: 'Configuración de sueldo' });
  await settings.locator('select').first().selectOption('monthly');
  await settings.getByRole('button', { name: 'Listo', exact: true }).click();

  await expect(page.getByText('Mes completo', { exact: true })).toBeVisible();
  await expect(page.getByText('1ª Quincena (1–15)', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Total a facturar', { exact: true })).toBeVisible();
});

test('creates an installment expense in demo mode', async ({ page }) => {
  await enterDemo(page);
  await goTo(page, 'Pagos');

  const card = page.locator('section').filter({ hasText: 'Visa Demo' }).first();
  await card.getByTitle('Agregar gasto en esta tarjeta').click();
  await card.getByPlaceholder('Descripción...').fill('Curso E2E');

  const newRow = card.locator('tbody tr').last();
  // Clear purchase date so the installment stays in the displayed month regardless of Visa Demo's closing rule.
  await newRow.locator('input[type="date"]').fill('');
  await newRow.locator('select').first().selectOption('installments');
  await newRow.getByTitle('Cuota inicial').fill('1');
  await newRow.getByTitle('Total cuotas').fill('3');
  await newRow.getByPlaceholder('0.00').fill('30000');
  await newRow.getByTitle('Guardar', { exact: true }).click();

  await expect(card.getByText('Curso E2E', { exact: true })).toBeVisible();
  await expect(card.getByText('1/3', { exact: true })).toBeVisible();
});

test('changes month and hides a current-month installment in the next month', async ({ page }) => {
  await enterDemo(page);
  await goTo(page, 'Pagos');
  await expect(page.getByText('Notebook (6 cuotas)', { exact: true })).toBeVisible();

  const now = new Date();
  const currentLabel = `${monthNames[now.getMonth()]} ${now.getFullYear()}`;
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const nextLabel = `${monthNames[next.getMonth()]} ${next.getFullYear()}`;

  const current = page.getByText(currentLabel, { exact: true });
  await expect(current).toBeVisible();
  await current.locator('..').getByRole('button').last().click();
  await expect(page.getByText(nextLabel, { exact: true })).toBeVisible();
  await expect(page.getByText('Notebook (6 cuotas)', { exact: true })).toHaveCount(0);

  await page.getByText(nextLabel, { exact: true }).locator('..').getByRole('button').first().click();
  await expect(page.getByText(currentLabel, { exact: true })).toBeVisible();
  await expect(page.getByText('Notebook (6 cuotas)', { exact: true })).toBeVisible();
});

test('creates a configurable side job, computes payday wave, keeps next-month payday in current work month, and updates salary summary', async ({ page }) => {
  await enterDemo(page);
  await goTo(page, 'Sueldo');

  await page.getByRole('button', { name: 'Gestionar trabajos' }).click();
  const modal = page.locator('.fixed.inset-0').filter({ hasText: 'Trabajos y clientes aparte' });
  await modal.getByPlaceholder('Ej. Clases, QA Freelance').fill('QA Freelance');
  await modal.locator('select').nth(2).selectOption('biweekly');
  await modal.getByRole('button', { name: 'Agregar trabajo', exact: true }).click();
  await expect(modal.getByText('QA Freelance', { exact: true })).toBeVisible();
  await modal.locator('button').first().click();

  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const nextMonthDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const nextYm = `${nextMonthDate.getFullYear()}-${String(nextMonthDate.getMonth() + 1).padStart(2, '0')}`;
  const shortMonths = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const nextMonthAbbr = shortMonths[nextMonthDate.getMonth()];
  const sideJobsCard = page.getByRole('region', { name: /trabajos extras/i });

  // Verify the 1st-of-this-month preset works alongside existing presets
  await sideJobsCard.locator('input[type="date"]').nth(0).fill(`${ym}-10`);
  await expect(sideJobsCard.locator('input[type="date"]').nth(1)).toHaveValue(`${ym}-16`);
  await sideJobsCard.getByRole('button', { name: '1.º este mes', exact: true }).click();
  await expect(sideJobsCard.locator('input[type="date"]').nth(1)).toHaveValue(`${ym}-01`);
  await sideJobsCard.getByRole('button', { name: '16 este mes', exact: true }).click();
  await expect(sideJobsCard.locator('input[type="date"]').nth(1)).toHaveValue(`${ym}-16`);

  await sideJobsCard.getByPlaceholder('Descripción / trabajo...').fill('Sprint 1');
  await sideJobsCard.getByPlaceholder('Monto').fill('45000');
  await sideJobsCard.getByTitle('Registrar ingreso aparte').click();

  await expect(sideJobsCard.getByText('Sprint 1', { exact: true })).toBeVisible();
  await expect(sideJobsCard.getByText('Ola 2', { exact: true }).last()).toBeVisible();
  await expect(sideJobsCard.getByText('1ª Q', { exact: true }).last()).toBeVisible();

  await sideJobsCard.getByTitle('Editar').first().click();
  await sideJobsCard.getByPlaceholder('Descripción', { exact: true }).fill('Sprint 1 editado');
  await sideJobsCard.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(sideJobsCard.getByText('Sprint 1 editado', { exact: true })).toBeVisible();

  await sideJobsCard.getByRole('button', { name: 'Cobrar', exact: true }).click();
  await expect(sideJobsCard.getByRole('button', { name: 'Cobrado ✓', exact: true })).toBeVisible();

  const q1Card = page.locator('aside > div').filter({ hasText: '1ª Quincena (1–15)' }).first();
  const q2Card = page.locator('aside > div').filter({ hasText: '2ª Quincena (16–fin)' }).first();
  const q2InvoiceBefore = await q2Card.getByText('Total a facturar').locator('..').textContent();

  // Add a late-month entry paid on the 1st of next month: must remain in current work month & update 2ª Quincena + Total del mes
  await sideJobsCard.getByPlaceholder('Descripción / trabajo...').fill('Sprint 2 cierre');
  await sideJobsCard.getByPlaceholder('Monto').fill('60000');
  await sideJobsCard.locator('input[type="date"]').nth(0).fill(`${ym}-23`);
  await sideJobsCard.getByRole('button', { name: '1.º próx. mes', exact: true }).click();
  await expect(sideJobsCard.locator('input[type="date"]').nth(1)).toHaveValue(`${nextYm}-01`);
  await sideJobsCard.getByTitle('Registrar ingreso aparte').click();

  await expect(sideJobsCard.getByText('Sprint 2 cierre', { exact: true })).toBeVisible();
  await expect(sideJobsCard.getByText(`Ola 1 ${nextMonthAbbr}`, { exact: true }).last()).toBeVisible();
  await expect(sideJobsCard.getByText('2ª Q', { exact: true }).last()).toBeVisible();
  await expect(sideJobsCard.getByRole('button', { name: 'Este mes (2)' })).toBeVisible();

  // Verify quincena cards and bottom monthly summary integrate extras without altering Total a facturar
  const q2InvoiceAfter = await q2Card.getByText('Total a facturar').locator('..').textContent();
  expect(q2InvoiceAfter).toBe(q2InvoiceBefore);
  await expect(q1Card.getByText('Total quincena con extras')).toBeVisible();
  await expect(q2Card.getByText('Total quincena con extras')).toBeVisible();

  const monthSummary = page.getByRole('region', { name: 'Total del mes' });
  await expect(monthSummary.getByText('Trabajos extras')).toBeVisible();
  await expect(monthSummary.getByText('Total del mes (con extras)')).toBeVisible();

  // Navigate to Inicio and switch to next month: uncollected $60.000 (paid 1st of next month)
  // must count in Disponible este mes, Ola 1 · Pagos del 1.º, and Desglose without marking Cobrado.
  await goTo(page, 'Inicio');
  const currentLabel = `${monthNames[now.getMonth()]} ${now.getFullYear()}`;
  const nextLabel = `${monthNames[nextMonthDate.getMonth()]} ${nextMonthDate.getFullYear()}`;
  await page.getByText(currentLabel, { exact: true }).locator('..').getByRole('button').last().click();
  await expect(page.getByText(nextLabel, { exact: true })).toBeVisible();

  await expect(page.getByText(/Extras:\s*\$\s*60\.000,00/)).toBeVisible();
  await expect(page.getByText('(pend. de cobro)')).toBeVisible();

  const wave1Section = page.locator('section').filter({ hasText: 'Ola 1 · Pagos del 1.º' }).first();
  await expect(wave1Section.getByText(/Extras Ola 1:\s*\$\s*60\.000,00/)).toBeVisible();

  // Open Desglose modal and confirm pending extras appear in member breakdown
  await page.getByRole('button', { name: 'Desglose' }).click();
  const breakdownModal = page.locator('.fixed.inset-0').filter({ hasText: 'Desglose de sueldos e ingresos' });
  await expect(breakdownModal).toBeVisible();
  await expect(breakdownModal.getByText(/Extras \(Ola 1\)/)).toBeVisible();
  await expect(breakdownModal.getByText(/\$\s*60\.000,00/).first()).toBeVisible();
});

test('scopes previous month remainder override to the active month only', async ({ page }) => {
  await enterDemo(page);

  const now = new Date();
  const currentLabel = `${monthNames[now.getMonth()]} ${now.getFullYear()}`;
  const nextDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const nextLabel = `${monthNames[nextDate.getMonth()]} ${nextDate.getFullYear()}`;
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevLabel = `${monthNames[prevDate.getMonth()]} ${prevDate.getFullYear()}`;

  const carryOverBox = page.getByText('Resto del mes pasado', { exact: true }).locator('../..');
  const goNextMonth = async (fromLabel: string, toLabel: string) => {
    await page.getByText(fromLabel, { exact: true }).locator('..').getByRole('button').last().click();
    await expect(page.getByText(toLabel, { exact: true })).toBeVisible();
  };
  const goPrevMonth = async (fromLabel: string, toLabel: string) => {
    await page.getByText(fromLabel, { exact: true }).locator('..').getByRole('button').first().click();
    await expect(page.getByText(toLabel, { exact: true })).toBeVisible();
  };

  await expect(carryOverBox.getByText(/\$\s*0,00/)).toBeVisible();

  // Set override on current month
  await carryOverBox.getByTitle('Pisar resto').click();
  await carryOverBox.locator('input').fill('25000');
  await carryOverBox.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(carryOverBox.getByText(/\$\s*25\.000,00/)).toBeVisible();
  await expect(carryOverBox.getByTitle('Volver al automático')).toBeVisible();

  // Next month must remain $ 0,00 without a reset button
  await goNextMonth(currentLabel, nextLabel);
  await expect(carryOverBox.getByText(/\$\s*0,00/)).toBeVisible();
  await expect(carryOverBox.getByTitle('Volver al automático')).toHaveCount(0);

  // Returning to current month preserves the saved override
  await goPrevMonth(nextLabel, currentLabel);
  await expect(carryOverBox.getByText(/\$\s*25\.000,00/)).toBeVisible();

  // Previous month must also remain $ 0,00; save a separate override there to verify isolated reset
  await goPrevMonth(currentLabel, prevLabel);
  await expect(carryOverBox.getByText(/\$\s*0,00/)).toBeVisible();
  await expect(carryOverBox.getByTitle('Volver al automático')).toHaveCount(0);

  await carryOverBox.getByTitle('Pisar resto').click();
  await carryOverBox.locator('input').fill('10000');
  await carryOverBox.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(carryOverBox.getByText(/\$\s*10\.000,00/)).toBeVisible();

  // Open inline edit on previous month without saving, navigate back to current month,
  // and verify the inline edit input closes cleanly and current month still shows $ 25.000,00
  await carryOverBox.getByTitle('Pisar resto').click();
  await carryOverBox.locator('input').fill('99999');
  await goNextMonth(prevLabel, currentLabel);
  await expect(carryOverBox.locator('input')).toHaveCount(0);
  await expect(carryOverBox.getByText(/\$\s*25\.000,00/)).toBeVisible();

  // Reset current month only -> current month returns to $ 0,00 while previous month keeps $ 10.000,00
  await carryOverBox.getByTitle('Volver al automático').click();
  await expect(carryOverBox.getByText(/\$\s*0,00/)).toBeVisible();
  await expect(carryOverBox.getByTitle('Volver al automático')).toHaveCount(0);

  await goPrevMonth(currentLabel, prevLabel);
  await expect(carryOverBox.getByText(/\$\s*10\.000,00/)).toBeVisible();
  await expect(carryOverBox.getByTitle('Volver al automático')).toBeVisible();
});
