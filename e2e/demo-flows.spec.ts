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

async function goTo(page: Page, section: 'Sueldo' | 'Pagos') {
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

test('creates a configurable side job, computes payday wave, edits and collects entry', async ({ page }) => {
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
  const sideJobsCard = page.getByRole('region', { name: /trabajos aparte/i });

  await sideJobsCard.getByPlaceholder('Descripción / trabajo...').fill('Sprint 1');
  await sideJobsCard.getByPlaceholder('Monto').fill('45000');
  await sideJobsCard.locator('input[type="date"]').nth(0).fill(`${ym}-10`);
  await expect(sideJobsCard.locator('input[type="date"]').nth(1)).toHaveValue(`${ym}-16`);
  await sideJobsCard.getByTitle('Registrar ingreso aparte').click();

  await expect(sideJobsCard.getByText('Sprint 1', { exact: true })).toBeVisible();
  await expect(sideJobsCard.getByText('Ola 2', { exact: true }).last()).toBeVisible();

  await sideJobsCard.getByTitle('Editar').first().click();
  await sideJobsCard.getByPlaceholder('Descripción', { exact: true }).fill('Sprint 1 editado');
  await sideJobsCard.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(sideJobsCard.getByText('Sprint 1 editado', { exact: true })).toBeVisible();

  await sideJobsCard.getByRole('button', { name: 'Cobrar', exact: true }).click();
  await expect(sideJobsCard.getByRole('button', { name: 'Cobrado ✓', exact: true })).toBeVisible();
});
