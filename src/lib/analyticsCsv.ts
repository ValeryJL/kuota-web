import { es } from '../i18n/es';

interface AnalyticsSlice {
  label: string;
  amount: number;
}

interface AnalyticsProjection {
  label: string;
  instSum: number;
  fixedSum: number;
  total: number;
  projectedIncome: number;
  netProjected: number;
}

function escapeCell(value: string | number): string {
  let text = String(value);
  // Prevent user-provided names from being interpreted as spreadsheet formulas.
  if (typeof value === 'string' && /^\s*[=+@-]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function buildAnalyticsCsv(
  slices: AnalyticsSlice[],
  projection: AnalyticsProjection[],
  period: string,
  currency: string,
): string {
  const rows: (string | number)[][] = [['Sección', 'Concepto', 'Monto', 'Detalle']];
  const detail = `${period} · ${currency}`;
  for (const slice of slices) {
    rows.push([es.analytics.pieTitle, slice.label, slice.amount, detail]);
  }
  rows.push([es.analytics.pieTitle, es.analytics.totalMonth,
    slices.reduce((sum, slice) => sum + slice.amount, 0), detail]);
  for (const month of projection) {
    const monthDetail = `${month.label} · ${currency}`;
    for (const [concept, amount] of [
      ['Gastos', month.total],
      ['Facturación est.', month.projectedIncome],
      ['Saldo neto est.', month.netProjected],
      ['Cuotas', month.instSum],
      ['Fijos', month.fixedSum],
    ] as const) {
      rows.push([es.analytics.projectionTitle, concept, amount, monthDetail]);
    }
  }
  // UTF-8 BOM preserves Spanish accents when opening the download in Excel.
  return '\uFEFF' + rows.map((row) => row.map(escapeCell).join(',')).join('\r\n') + '\r\n';
}
