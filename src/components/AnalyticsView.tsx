import { useMemo, useState } from 'react';
import { es } from '../i18n/es';
import { buildAnalyticsCsv } from '../lib/analyticsCsv';
import {
  calculateFullSalarySummary,
  calculateHoursFromTimes,
  formatCurrency,
  getWorkingDaysInMonth,
  resolveFixedAmountForMonth,
} from '../lib/calculations';
import {
  getDefaultArgentinaHolidays,
  getMonthKey,
  isFixedPlanActiveInMonth,
  type CardRecord,
  type ExpenseInstallmentRecord,
  type ExpensePlanRecord,
  type FixedExpenseValueRecord,
  type IncomeItemRecord,
  type IndexRateRecord,
  type PaymentSpaceRecord,
} from '../lib/kuotaStore';

export type SpaceFilter = 'all' | 'personal' | string;

/** True when an item stored under `spaceId` belongs to the selected space filter. */
export function matchesSpaceFilter(
  spaceId: string | null,
  spaceFilter: SpaceFilter,
  personalSpaceIds: ReadonlySet<string>,
): boolean {
  if (spaceFilter === 'all') return true;
  if (spaceFilter === 'personal') return spaceId === null || personalSpaceIds.has(spaceId);
  return spaceId === spaceFilter;
}

/**
 * Resolves the effective space for a plan or installment: when a payment card
 * exists, its current space takes precedence over `planSpaceId` (matching
 * `PaymentsView`, since reassigning a card only updates `card.spaceId`).
 */
export function resolveEffectiveSpaceId(
  paymentMethodId: string | null,
  planSpaceId: string | null | undefined,
  cardSpaceById: ReadonlyMap<string, string | null>,
): string | null {
  if (paymentMethodId && cardSpaceById.has(paymentMethodId)) {
    return cardSpaceById.get(paymentMethodId) ?? null;
  }
  return planSpaceId ?? null;
}

interface AnalyticsViewProps {
  year: number;
  month: number;
  currency: string;
  currencyFormat: string;
  hourlyRate: number;
  defaultStartTime: string;
  defaultEndTime: string;
  incomeItems: IncomeItemRecord[];
  cards: CardRecord[];
  plans: ExpensePlanRecord[];
  installments: ExpenseInstallmentRecord[];
  fixedValues: FixedExpenseValueRecord[];
  indexRates: IndexRateRecord[];
  spaces: PaymentSpaceRecord[];
  sharedMonthlyIncomeByMonth?: Record<string, number>;
  sharedBaselineIncome?: number;
}

const PIE_COLORS = ['#6366F1', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6', '#EF4444'];

export function AnalyticsView({
  year,
  month,
  currency,
  currencyFormat,
  hourlyRate,
  defaultStartTime,
  defaultEndTime,
  incomeItems,
  cards,
  plans,
  installments,
  fixedValues,
  indexRates,
  spaces,
  sharedMonthlyIncomeByMonth = {},
  sharedBaselineIncome = 0,
}: AnalyticsViewProps) {
  const fmt = (v: number) => formatCurrency(v, currency, currencyFormat);

  const [spaceFilter, setSpaceFilter] = useState<SpaceFilter>('all');
  const sharedSpaces = useMemo(() => spaces.filter((s) => s.spaceType !== 'personal'), [spaces]);
  const personalSpaceIds = useMemo(
    () => new Set(spaces.filter((s) => s.spaceType === 'personal').map((s) => s.id)),
    [spaces],
  );
  const planSpaceById = useMemo(() => new Map(plans.map((p) => [p.id, p.spaceId])), [plans]);
  const cardSpaceById = useMemo(() => new Map(cards.map((c) => [c.id, c.spaceId])), [cards]);
  // Cards carry their own spaceId; plans and installments inherit their card's
  // current space when linked to an existing card (matching PaymentsView),
  // falling back to the plan's spaceId when there is no card.
  const filteredCards = cards.filter((c) => matchesSpaceFilter(c.spaceId, spaceFilter, personalSpaceIds));
  const filteredPlans = plans.filter((p) =>
    matchesSpaceFilter(
      resolveEffectiveSpaceId(p.paymentMethodId, p.spaceId, cardSpaceById),
      spaceFilter,
      personalSpaceIds,
    ),
  );
  const filteredInstallments = installments.filter((inst) =>
    matchesSpaceFilter(
      resolveEffectiveSpaceId(inst.paymentMethodId, planSpaceById.get(inst.planId), cardSpaceById),
      spaceFilter,
      personalSpaceIds,
    ),
  );

  // 1. Pie chart: expenses by card for current month
  const sliceMap = new Map<string, { label: string; amount: number; color: string }>();
  for (const inst of filteredInstallments) {
    if (inst.year !== year || inst.month !== month) continue;
    const plan = plans.find((p) => p.id === inst.planId);
    if (plan?.kind === 'fixed') continue;
    const amt = inst.amount;
    const card = filteredCards.find((c) => c.id === inst.paymentMethodId);
    const key = card?.id ?? 'fixed';
    const label = card?.name ?? es.payments.groupFixedNoCard;
    const prev = sliceMap.get(key);
    sliceMap.set(key, {
      label,
      amount: (prev?.amount ?? 0) + amt,
      color: card?.colorHex ?? PIE_COLORS[sliceMap.size % PIE_COLORS.length],
    });
  }
  for (const plan of filteredPlans) {
    if (!isFixedPlanActiveInMonth(plan, year, month)) continue;
    const amt = resolveFixedAmountForMonth(
      plan,
      fixedValues.filter((v) => v.planId === plan.id),
      indexRates,
      year,
      month,
    );
    const card = filteredCards.find((c) => c.id === plan.paymentMethodId);
    const key = card?.id ?? 'fixed';
    const label = card?.name ?? es.payments.groupFixedNoCard;
    const prev = sliceMap.get(key);
    sliceMap.set(key, {
      label,
      amount: (prev?.amount ?? 0) + amt,
      color: card?.colorHex ?? PIE_COLORS[sliceMap.size % PIE_COLORS.length],
    });
  }
  const slices = Array.from(sliceMap.values()).filter((s) => s.amount > 0);
  const totalMonth = slices.reduce((acc, s) => acc + s.amount, 0);

  // Build SVG conic-gradient style for clean donut
  let accumPct = 0;
  const gradientStops = slices
    .map((s) => {
      const pct = totalMonth > 0 ? (s.amount / totalMonth) * 100 : 0;
      const start = accumPct;
      accumPct += pct;
      return `${s.color} ${start.toFixed(2)}% ${accumPct.toFixed(2)}%`;
    })
    .join(', ');

  // 2. Last 12 months comparison (uses actual installments where available, otherwise baseline fixed)
  const history12 = Array.from({ length: 12 }, (_, idx) => {
    const offset = idx - 11;
    const d = new Date(year, month - 1 + offset, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const monthInsts = filteredInstallments.filter((i) => i.year === y && i.month === m);
    let sum = monthInsts.reduce((acc, i) => acc + i.amount, 0);
    if (sum === 0 && offset < 0) {
      // Show fixed baseline for historical comparison when no installments recorded
      sum = filteredPlans
        .filter((p) => isFixedPlanActiveInMonth(p, y, m))
        .reduce(
          (acc, p) =>
            acc +
            resolveFixedAmountForMonth(
              p,
              fixedValues.filter((v) => v.planId === p.id),
              indexRates,
              y,
              m,
            ),
          0,
        );
    }
    return { label: `${es.app.monthNames[m - 1].slice(0, 3)}`, sum };
  });
  const maxHist = Math.max(1, ...history12.map((h) => h.sum));

  // 3. Projection next 6 months (pending installments + estimated fixed)
  const projection6 = Array.from({ length: 6 }, (_, idx) => {
    const offset = idx + 1;
    const d = new Date(year, month - 1 + offset, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;

    // Pending installments scheduled for (y, m)
    let instSum = 0;
    for (const p of filteredPlans) {
      if (p.kind !== 'installments') continue;
      const startTotal = p.startYear * 12 + p.startMonth;
      const targetTotal = y * 12 + m;
      const instNum = p.startInstallment + (targetTotal - startTotal);
      if (instNum >= p.startInstallment && instNum <= p.totalInstallments) {
        instSum += p.installmentAmount;
      }
    }

    // Fixed expenses (with optional periodic indexation)
    let fixedSum = 0;
    for (const p of filteredPlans) {
      if (!isFixedPlanActiveInMonth(p, y, m)) continue;
      fixedSum += resolveFixedAmountForMonth(
        p,
        fixedValues.filter((v) => v.planId === p.id),
        indexRates,
        y,
        m,
      );
    }

    const dailyHours = calculateHoursFromTimes(defaultStartTime, defaultEndTime) || 10;
    const wDays = getWorkingDaysInMonth(y, m, getDefaultArgentinaHolidays(m));
    const ownProjectedIncome =
      hourlyRate > 0
        ? calculateFullSalarySummary(wDays.length * dailyHours, hourlyRate, incomeItems, 0).toInvoice
        : 0;
    const mKey = getMonthKey(y, m);
    // Personal excludes shared income: it belongs to the shared spaces.
    const sharedProjectedIncome =
      spaceFilter === 'personal' ? 0 : (sharedMonthlyIncomeByMonth[mKey] ?? sharedBaselineIncome);
    const projectedIncome = ownProjectedIncome + sharedProjectedIncome;

    return {
      label: `${es.app.monthNames[m - 1].slice(0, 3)} ${String(y).slice(-2)}`,
      instSum,
      fixedSum,
      total: instSum + fixedSum,
      projectedIncome,
      netProjected: projectedIncome - (instSum + fixedSum),
    };
  });

  const handleExportCsv = () => {
    const period = `${year}-${String(month).padStart(2, '0')}`;
    const csv = buildAnalyticsCsv(slices, projection6, period, currency);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `kuota-analiticas-${period}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">{es.analytics.title}</h1>
          <p className="text-sm text-[#94A3B8]">{es.analytics.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
        >
          {es.analytics.exportCsv}
        </button>
      </div>

      {/* Filtro por espacio */}
      <div className="inline-flex w-fit flex-wrap gap-1.5 rounded-xl border border-white/10 bg-[#171B24] p-1">
        {[
          { id: 'all', label: es.analytics.filterAllSpaces },
          { id: 'personal', label: es.analytics.filterPersonal },
          ...sharedSpaces.map((s) => ({ id: s.id, label: s.name })),
        ].map((sp) => {
          const active = spaceFilter === sp.id;
          return (
            <button
              key={sp.id}
              type="button"
              onClick={() => setSpaceFilter(sp.id)}
              className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                active ? 'bg-indigo-600 text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              {sp.label}
            </button>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Torta por tarjeta */}
        <section className="rounded-xl border border-white/10 bg-[#171B24] p-5 space-y-4">
          <h2 className="text-base font-medium text-white">{es.analytics.pieTitle}</h2>
          {slices.length === 0 ? (
            <p className="text-xs text-[#94A3B8]">{es.analytics.noData}</p>
          ) : (
            <div className="flex flex-wrap items-center gap-6">
              <div
                className="relative h-44 w-44 rounded-full shrink-0"
                style={{ background: `conic-gradient(${gradientStops})` }}
              >
                <div className="absolute inset-6 flex flex-col items-center justify-center rounded-full bg-[#171B24] text-center">
                  <span className="text-[10px] text-[#94A3B8]">{es.analytics.totalMonth}</span>
                  <span className="text-xs font-semibold text-white">{fmt(totalMonth)}</span>
                </div>
              </div>
              <div className="flex-1 space-y-2 text-xs">
                {slices.map((s) => (
                  <div key={s.label} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                      <span className="text-[#E2E8F0]">{s.label}</span>
                    </div>
                    <span className="font-medium text-white">
                      {fmt(s.amount)} ({((s.amount / totalMonth) * 100).toFixed(0)}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Últimos 12 meses */}
        <section className="rounded-xl border border-white/10 bg-[#171B24] p-5 space-y-4">
          <h2 className="text-base font-medium text-white">{es.analytics.historyTitle}</h2>
          <div className="flex h-44 items-end gap-2 pt-4">
            {history12.map((h, i) => {
              const heightPct = Math.max(6, (h.sum / maxHist) * 100);
              return (
                <div key={`${h.label}-${i}`} className="flex flex-1 flex-col items-center gap-1.5">
                  <div className="flex w-full flex-1 items-end">
                    <div
                      className="w-full rounded-t bg-indigo-500/80 transition-all hover:bg-indigo-400"
                      style={{ height: `${heightPct}%` }}
                      title={`${h.label}: ${fmt(h.sum)}`}
                    />
                  </div>
                  <span className="text-[10px] text-[#94A3B8]">{h.label}</span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Proyección próximos 6 meses */}
      <section className="rounded-xl border border-white/10 bg-[#171B24] p-5 space-y-4">
        <div>
          <h2 className="text-base font-medium text-white">{es.analytics.projectionTitle}</h2>
          <p className="text-xs text-[#94A3B8]">{es.analytics.projectionSubtitle}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {projection6.map((p) => (
            <div key={p.label} className="rounded-lg border border-white/10 bg-[#0F1218] p-4 space-y-1.5">
              <p className="text-xs font-medium text-[#94A3B8]">{p.label}</p>
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-[#94A3B8]">Gastos:</span>
                <span className="text-sm font-semibold text-white">{fmt(p.total)}</span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-[#94A3B8]">Facturación est.:</span>
                <span className="text-sm font-semibold text-sky-400">{fmt(p.projectedIncome)}</span>
              </div>
              <div className="flex items-baseline justify-between border-t border-white/10 pt-1">
                <span className="text-xs text-[#94A3B8]">Saldo neto est.:</span>
                <span className={`text-sm font-semibold ${p.netProjected >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {fmt(p.netProjected)}
                </span>
              </div>
              <p className="text-[11px] text-[#64748B]">
                Cuotas: {fmt(p.instSum)} · Fijos: {fmt(p.fixedSum)}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
