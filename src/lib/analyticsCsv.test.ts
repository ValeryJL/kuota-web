import { describe, expect, it } from 'vitest';
import { buildAnalyticsCsv } from './analyticsCsv';

describe('buildAnalyticsCsv', () => {
  it('exports the card summary and all five values for each projected month', () => {
    const projection = Array.from({ length: 6 }, (_, i) => ({
      label: `Mes ${i + 1}`, instSum: 100.25, fixedSum: 200,
      total: 300.25, projectedIncome: 250, netProjected: -50.25,
    }));
    const csv = buildAnalyticsCsv([
      { label: 'Visa', amount: 100.25 }, { label: 'Sin tarjeta', amount: 200 },
    ], projection, '2026-12', 'ARS');
    expect(csv.startsWith('\uFEFFSección,Concepto,Monto,Detalle\r\n')).toBe(true);
    expect(csv).toContain('Gastos por tarjeta este mes,Total del mes,300.25,2026-12 · ARS');
    for (let i = 1; i <= 6; i++) {
      for (const [label, amount] of [
        ['Gastos', 300.25], ['Facturación est.', 250], ['Saldo neto est.', -50.25],
        ['Cuotas', 100.25], ['Fijos', 200],
      ]) {
        expect(csv).toContain(`Proyección próximos 6 meses,${label},${amount},Mes ${i} · ARS`);
      }
    }
    expect(csv.trim().split('\r\n')).toHaveLength(34);
  });

  it('escapes commas, double quotes and line breaks in card names', () => {
    const csv = buildAnalyticsCsv([{ label: 'Visa, "Casa"\r\nExtra', amount: 1 }], [], '2026-12', 'ARS');
    expect(csv).toContain(',"Visa, ""Casa""\r\nExtra",1,');
  });

  it('exports an empty summary without invalid amounts', () => {
    expect(buildAnalyticsCsv([], [], '2026-12', 'USD')).toBe(
      '\uFEFFSección,Concepto,Monto,Detalle\r\n' +
      'Gastos por tarjeta este mes,Total del mes,0,2026-12 · USD\r\n',
    );
  });

  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '  =1+1', '\t=1+1'])(
    'exports the card name %j as text instead of a formula', (label) => {
      expect(buildAnalyticsCsv([{ label, amount: 10 }], [], '2026-12', 'ARS'))
        .toContain(`,'${label},10,`);
    },
  );
});
