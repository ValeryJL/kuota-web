import { useEffect, useState } from 'react';
import { ArrowRight, Calendar, CheckCircle2, Circle, Edit3, PiggyBank, RotateCcw, Users, X } from 'lucide-react';
import { es } from '../i18n/es';
import {
  calculateExpectedRemainder,
  formatCurrency,
  resolveCardDatesForMonth,
  sortCardsByDueDate,
} from '../lib/calculations';
import type { CardRecord, PaymentDateConfig, SharedSalaryBreakdownItem } from '../lib/kuotaStore';
import type { CurrencySideJobTotals } from '../lib/sideJobs';
import type { AccentTheme } from '../lib/theme';

export interface DashboardCardTotals {
  card: CardRecord;
  total: number;
  paid: number;
}

export interface DashboardNoCardItem {
  id: string;
  description: string;
  total: number;
  paid: number;
  paymentDateId: string | null;
}

interface DashboardViewProps {
  year: number;
  month: number;
  accent: AccentTheme;
  currency: string;
  currencyFormat: string;
  monthlyIncome: number;
  sharedIncome?: number;
  prevMonthQ2Income: number;
  currentMonthQ1Income: number;
  currentMonthQ2Income: number;
  extrasAndSharedIncome: number;
  wave1ExtrasIncome?: number;
  wave2ExtrasIncome?: number;
  pendingSideJobsTotal?: number;
  pendingWave1SideJobs?: number;
  pendingWave2SideJobs?: number;
  foreignSideJobsSummary?: Array<{ currency: string } & CurrencySideJobTotals>;
  computedPreviousRemainder: number;
  carryOverOverride: number | null;
  onSetCarryOverOverride: (val: number | null) => void;
  cardTotals: DashboardCardTotals[];
  fixedNoCardTotal: number;
  fixedNoCardPaid: number;
  noCardItems?: DashboardNoCardItem[];
  paymentDates: PaymentDateConfig[];
  ownSalaryBreakdown?: {
    name: string;
    prevMonthQ2: number;
    currentMonthQ1: number;
    currentMonthQ2: number;
    extras: number;
    extrasWave1?: number;
    extrasWave2?: number;
    extrasPending?: number;
  };
  sharedSalaryBreakdown?: SharedSalaryBreakdownItem[];
}

export function DashboardView({
  year,
  month,
  accent,
  currency,
  currencyFormat,
  prevMonthQ2Income,
  currentMonthQ1Income,
  currentMonthQ2Income,
  extrasAndSharedIncome,
  wave1ExtrasIncome = 0,
  wave2ExtrasIncome,
  pendingSideJobsTotal = 0,
  pendingWave1SideJobs = 0,
  pendingWave2SideJobs = 0,
  foreignSideJobsSummary = [],
  computedPreviousRemainder,
  carryOverOverride,
  onSetCarryOverOverride,
  cardTotals,
  fixedNoCardTotal,
  fixedNoCardPaid,
  noCardItems = [],
  paymentDates,
  ownSalaryBreakdown,
  sharedSalaryBreakdown = [],
}: DashboardViewProps) {
  const [editingCarryOver, setEditingCarryOver] = useState(false);
  const [carryOverInput, setCarryOverInput] = useState('');
  const [showIncomeModal, setShowIncomeModal] = useState(false);

  useEffect(() => {
    setEditingCarryOver(false);
    setCarryOverInput('');
  }, [year, month]);

  const fmt = (v: number, cur = currency) => formatCurrency(v, cur, currencyFormat);

  const effectiveWave1Extras = wave1ExtrasIncome;
  const effectiveWave2Extras = wave2ExtrasIncome ?? extrasAndSharedIncome - effectiveWave1Extras;
  const totalExtrasIncome = effectiveWave1Extras + effectiveWave2Extras;

  const effectivePreviousRemainder = carryOverOverride ?? computedPreviousRemainder;
  const availableWithoutQ2 =
    prevMonthQ2Income + currentMonthQ1Income + effectivePreviousRemainder + totalExtrasIncome;

  const totalToPay = cardTotals.reduce((acc, c) => acc + c.total, 0) + fixedNoCardTotal;
  const totalPaid = cardTotals.reduce((acc, c) => acc + c.paid, 0) + fixedNoCardPaid;
  const pendingToPay = totalToPay - totalPaid;

  const availableRemainder = calculateExpectedRemainder(
    prevMonthQ2Income + currentMonthQ1Income + totalExtrasIncome,
    effectivePreviousRemainder,
    totalToPay,
  );

  const sortedCards = sortCardsByDueDate(
    cardTotals.map((ct) => ({ ...ct.card, _total: ct.total, _paid: ct.paid })),
    year,
    month,
  );

  // Split paymentDates into Ola 1 (<= 15, e.g. 1ro) and Ola 2 (> 15, e.g. 16)
  const wave1PayDates = paymentDates.filter((pd) => pd.dayOfMonth <= 15);
  const wave2PayDates = paymentDates.filter((pd) => pd.dayOfMonth > 15);

  const wave1PayDateIds = new Set(wave1PayDates.map((pd) => pd.id));
  const wave2PayDateIds = new Set(wave2PayDates.map((pd) => pd.id));

  const wave1CardIds = new Set(wave1PayDates.flatMap((pd) => pd.cardIds));
  const wave2CardIds = new Set(wave2PayDates.flatMap((pd) => pd.cardIds));

  const wave1Cards = cardTotals.filter((ct) => wave1CardIds.has(ct.card.id));
  const wave2Cards = cardTotals.filter(
    (ct) => wave2CardIds.has(ct.card.id) && !wave1CardIds.has(ct.card.id),
  );
  const unassignedCards = cardTotals.filter(
    (ct) => !wave1CardIds.has(ct.card.id) && !wave2CardIds.has(ct.card.id),
  );

  const wave2NoCardItems = noCardItems.filter(
    (item) => item.paymentDateId && wave2PayDateIds.has(item.paymentDateId),
  );
  const wave1NoCardItems = noCardItems.filter(
    (item) => !(item.paymentDateId && wave2PayDateIds.has(item.paymentDateId)) && (item.paymentDateId === null || wave1PayDateIds.has(item.paymentDateId) || !wave2PayDateIds.has(item.paymentDateId)),
  );

  const wave1NoCardTotal = wave1NoCardItems.reduce((acc, i) => acc + i.total, 0);
  const wave1NoCardPaid = wave1NoCardItems.reduce((acc, i) => acc + i.paid, 0);
  const wave2NoCardTotal = wave2NoCardItems.reduce((acc, i) => acc + i.total, 0);
  const wave2NoCardPaid = wave2NoCardItems.reduce((acc, i) => acc + i.paid, 0);

  const wave1Total =
    wave1Cards.reduce((acc, ct) => acc + ct.total, 0) + wave1NoCardTotal;
  const wave1Pending =
    wave1Cards.reduce((acc, ct) => acc + (ct.total - ct.paid), 0) +
    (wave1NoCardTotal - wave1NoCardPaid);
  const wave1Income = prevMonthQ2Income + effectivePreviousRemainder + effectiveWave1Extras;
  const wave1PostBalance = wave1Income - wave1Total;

  const wave2Total =
    wave2Cards.reduce((acc, ct) => acc + ct.total, 0) + wave2NoCardTotal;
  const wave2Pending =
    wave2Cards.reduce((acc, ct) => acc + (ct.total - ct.paid), 0) +
    (wave2NoCardTotal - wave2NoCardPaid);
  const wave2Available = wave1PostBalance + currentMonthQ1Income + effectiveWave2Extras;
  const wave2EndBalance = wave2Available - wave2Total;

  const unassignedTotal = unassignedCards.reduce((acc, ct) => acc + ct.total, 0);

  const handleSaveCarryOver = () => {
    const parsed = Number(carryOverInput.replace(',', '.'));
    if (Number.isFinite(parsed)) {
      onSetCarryOverOverride(parsed);
    }
    setEditingCarryOver(false);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">{es.dashboard.title}</h1>
        <p className="text-sm text-[#94A3B8]">
          Flujo real del mes: 2.ª quincena anterior + 1.ª quincena actual (sin contar la 2.ª de este mes).
        </p>
      </div>

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-white/10 bg-[#171B24] p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-[#94A3B8]">Disponible este mes (sin Q2)</p>
            <button
              type="button"
              onClick={() => setShowIncomeModal(true)}
              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-[#CBD5E1] hover:bg-white/10 hover:text-white"
            >
              <Users className="h-3 w-3" />
              Desglose
            </button>
          </div>
          <p className="mt-1 text-xl font-semibold text-emerald-400">{fmt(availableWithoutQ2)}</p>
          <p className="mt-1 text-[11px] text-[#64748B]">
            Q2 ant.: {fmt(prevMonthQ2Income)} · Q1 act.: {fmt(currentMonthQ1Income)}
          </p>
          {totalExtrasIncome > 0 && (
            <p className="text-[11px] text-[#94A3B8]">
              Extras: {fmt(totalExtrasIncome)}
              {effectiveWave1Extras > 0 && effectiveWave2Extras > 0
                ? ` (O1: ${fmt(effectiveWave1Extras)} · O2: ${fmt(effectiveWave2Extras)})`
                : ''}
              {pendingSideJobsTotal > 0 && pendingSideJobsTotal >= totalExtrasIncome && (
                <span className="ml-1 text-amber-300/90">(pend. de cobro)</span>
              )}
            </p>
          )}
          {pendingSideJobsTotal > 0 && pendingSideJobsTotal < totalExtrasIncome && (
            <p className="text-[11px] text-amber-300/90">
              Cobrado {fmt(totalExtrasIncome - pendingSideJobsTotal)} · Pend. {fmt(pendingSideJobsTotal)}
            </p>
          )}
          {foreignSideJobsSummary.map((fx) => (
            <p key={fx.currency} className="text-[11px] text-sky-300/90">
              {fx.currency}: {fx.collected > 0 ? `Cobrado ${fmt(fx.collected, fx.currency)}` : ''}
              {fx.collected > 0 && fx.pending > 0 ? ' · ' : ''}
              {fx.pending > 0 ? `Pend. ${fmt(fx.pending, fx.currency)}` : ''}
            </p>
          ))}
        </div>

        <div className="rounded-xl border border-white/10 bg-[#171B24] p-4">
          <p className="text-xs text-[#94A3B8]">{es.dashboard.kpiToPay}</p>
          <p className="mt-1 text-xl font-semibold text-white">{fmt(totalToPay)}</p>
          <p className="mt-1 text-xs text-[#64748B]">
            {es.dashboard.kpiPaid}: {fmt(totalPaid)} · {es.dashboard.pendingLabel}: {fmt(pendingToPay)}
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#171B24] p-4 space-y-2">
          <div>
            <p className="text-xs text-[#94A3B8]">Resto fin de mes (sin 2.ª quincena)</p>
            <p
              className={`mt-1 text-xl font-semibold ${
                availableRemainder >= 0 ? 'text-emerald-300' : 'text-rose-400'
              }`}
            >
              {fmt(availableRemainder)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#64748B]">
              {availableRemainder >= 0 ? 'Sobrante libre proyectado' : 'Faltante sin contar Q2'}
            </p>
          </div>

          <div className="border-t border-white/10 pt-2">
            <div className="flex items-center justify-between">
              <p className="text-[11px] text-[#94A3B8]">{es.dashboard.previousRemainderLabel}</p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setCarryOverInput(String(effectivePreviousRemainder));
                    setEditingCarryOver((v) => !v);
                  }}
                  className="text-xs text-[#94A3B8] hover:text-white"
                  title={es.dashboard.overrideCarryOver}
                >
                  <Edit3 className="h-3 w-3" />
                </button>
                {carryOverOverride !== null && (
                  <button
                    type="button"
                    onClick={() => onSetCarryOverOverride(null)}
                    className="text-xs text-amber-300 hover:text-amber-200"
                    title={es.dashboard.resetCarryOver}
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
            {editingCarryOver ? (
              <div className="mt-1.5 flex gap-1.5">
                <input
                  type="text"
                  inputMode="decimal"
                  value={carryOverInput}
                  onChange={(e) => setCarryOverInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSaveCarryOver()}
                  className="w-full rounded border border-white/15 bg-[#0F1218] px-2 py-0.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={handleSaveCarryOver}
                  className="rounded px-2 py-0.5 text-xs font-medium text-white"
                  style={{ backgroundColor: accent.hex }}
                >
                  OK
                </button>
              </div>
            ) : (
              <p className="text-xs font-medium text-white">{fmt(effectivePreviousRemainder)}</p>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#171B24] p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-[#94A3B8]">2.ª quincena (próximo 1.º)</p>
            <PiggyBank className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <p className="mt-1 text-xl font-semibold text-sky-300">{fmt(currentMonthQ2Income)}</p>
          <p className="mt-1 text-[11px] text-[#64748B]">
            Reservado para el 1.º del próximo mes
          </p>
        </div>
      </div>

      {/* Flujo en 2 olas de pago (1ro y 16) */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Ola 1: 1ro del mes */}
        <section className="rounded-xl border border-white/10 bg-[#171B24] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-sky-400" />
              <h2 className="text-base font-medium text-white">Ola 1 · Pagos del 1.º</h2>
            </div>
            <span className="rounded-full border border-sky-400/25 bg-sky-500/10 px-2.5 py-0.5 text-[11px] text-sky-200">
              Con Q2 mes anterior
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-lg border border-white/10 bg-[#0F1218] p-3 text-xs">
            <div>
              <p className="text-[#64748B]">Disponible</p>
              <p className="mt-0.5 font-semibold text-emerald-300">{fmt(wave1Income)}</p>
              {effectiveWave1Extras > 0 && (
                <p className="text-[10px] text-[#94A3B8]">
                  Extras Ola 1: {fmt(effectiveWave1Extras)}
                  {pendingWave1SideJobs > 0 && (
                    <span className="text-amber-300/90">
                      {pendingWave1SideJobs >= effectiveWave1Extras
                        ? ' (pend.)'
                        : ` (${fmt(pendingWave1SideJobs)} pend.)`}
                    </span>
                  )}
                </p>
              )}
            </div>
            <div>
              <p className="text-[#64748B]">A pagar</p>
              <p className="mt-0.5 font-semibold text-white">{fmt(wave1Total)}</p>
              <p className="text-[10px] text-[#94A3B8]">Pend.: {fmt(wave1Pending)}</p>
            </div>
            <div className="text-right">
              <p className="text-[#64748B]">Saldo post-1.º</p>
              <p
                className={`mt-0.5 font-semibold ${
                  wave1PostBalance >= 0 ? 'text-white' : 'text-rose-400'
                }`}
              >
                {fmt(wave1PostBalance)}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {wave1Cards.map((ct) => {
              const done = ct.total > 0 && ct.paid >= ct.total;
              return (
                <div
                  key={ct.card.id}
                  className="flex items-center justify-between rounded-lg border border-white/10 bg-[#0F1218] px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: ct.card.colorHex }}
                    />
                    <span className="font-medium text-white">{ct.card.name}</span>
                  </div>
                  <div className="text-right">
                    <span className="font-semibold text-white">{fmt(ct.total)}</span>
                    <span className="ml-2 text-[11px] text-[#94A3B8]">
                      {done ? 'Pagado' : `Pend. ${fmt(ct.total - ct.paid)}`}
                    </span>
                  </div>
                </div>
              );
            })}

            {wave1NoCardItems.map((item) => {
              const done = item.total > 0 && item.paid >= item.total;
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between rounded-lg border border-white/10 bg-[#0F1218] px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#64748B]" />
                    <span className="font-medium text-white">{item.description}</span>
                    <span className="text-[10px] text-[#64748B]">Sin tarjeta</span>
                  </div>
                  <div className="text-right">
                    <span className="font-semibold text-white">{fmt(item.total)}</span>
                    <span className="ml-2 text-[11px] text-[#94A3B8]">
                      {done ? 'Pagado' : `Pend. ${fmt(item.total - item.paid)}`}
                    </span>
                  </div>
                </div>
              );
            })}

            {wave1Cards.length === 0 && wave1NoCardItems.length === 0 && (
              <p className="text-xs text-[#64748B]">Sin tarjetas asignadas a fechas ≤ día 15.</p>
            )}
          </div>
        </section>

        {/* Ola 2: 16 del mes */}
        <section className="rounded-xl border border-white/10 bg-[#171B24] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ArrowRight className="h-4 w-4 text-emerald-400" />
              <h2 className="text-base font-medium text-white">Ola 2 · Pagos del 16</h2>
            </div>
            <span className="rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] text-emerald-200">
              Con Q1 de este mes + saldo del 1.º
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-lg border border-white/10 bg-[#0F1218] p-3 text-xs">
            <div>
              <p className="text-[#64748B]">Disponible</p>
              <p className="mt-0.5 font-semibold text-emerald-300">{fmt(wave2Available)}</p>
              <p className="text-[10px] text-[#94A3B8]">
                Q1: {fmt(currentMonthQ1Income)} {wave1PostBalance >= 0 ? '+' : '−'} {fmt(Math.abs(wave1PostBalance))}
                {effectiveWave2Extras > 0 ? ` + Ext. ${fmt(effectiveWave2Extras)}` : ''}
                {pendingWave2SideJobs > 0 && effectiveWave2Extras > 0 && (
                  <span className="text-amber-300/90">
                    {pendingWave2SideJobs >= effectiveWave2Extras
                      ? ' (pend.)'
                      : ` (${fmt(pendingWave2SideJobs)} pend.)`}
                  </span>
                )}
              </p>
            </div>
            <div>
              <p className="text-[#64748B]">A pagar</p>
              <p className="mt-0.5 font-semibold text-white">{fmt(wave2Total)}</p>
              <p className="text-[10px] text-[#94A3B8]">Pend.: {fmt(wave2Pending)}</p>
            </div>
            <div className="text-right">
              <p className="text-[#64748B]">Resto fin de mes</p>
              <p
                className={`mt-0.5 font-semibold ${
                  wave2EndBalance >= 0 ? 'text-emerald-300' : 'text-rose-400'
                }`}
              >
                {fmt(wave2EndBalance)}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {wave2Cards.map((ct) => {
              const done = ct.total > 0 && ct.paid >= ct.total;
              return (
                <div
                  key={ct.card.id}
                  className="flex items-center justify-between rounded-lg border border-white/10 bg-[#0F1218] px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: ct.card.colorHex }}
                    />
                    <span className="font-medium text-white">{ct.card.name}</span>
                  </div>
                  <div className="text-right">
                    <span className="font-semibold text-white">{fmt(ct.total)}</span>
                    <span className="ml-2 text-[11px] text-[#94A3B8]">
                      {done ? 'Pagado' : `Pend. ${fmt(ct.total - ct.paid)}`}
                    </span>
                  </div>
                </div>
              );
            })}

            {wave2NoCardItems.map((item) => {
              const done = item.total > 0 && item.paid >= item.total;
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between rounded-lg border border-white/10 bg-[#0F1218] px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#64748B]" />
                    <span className="font-medium text-white">{item.description}</span>
                    <span className="text-[10px] text-[#64748B]">Sin tarjeta</span>
                  </div>
                  <div className="text-right">
                    <span className="font-semibold text-white">{fmt(item.total)}</span>
                    <span className="ml-2 text-[11px] text-[#94A3B8]">
                      {done ? 'Pagado' : `Pend. ${fmt(item.total - item.paid)}`}
                    </span>
                  </div>
                </div>
              );
            })}

            {wave2Cards.length === 0 && wave2NoCardItems.length === 0 && (
              <p className="text-xs text-[#64748B]">Sin tarjetas asignadas a fechas &gt; día 15.</p>
            )}
          </div>

          {unassignedTotal > 0 && (
            <p className="text-[11px] text-amber-300/90">
              Nota: hay {fmt(unassignedTotal)} en tarjetas sin fecha de cobro asignada (descontado del resto total).
            </p>
          )}
        </section>
      </div>

      {/* Cronograma de vencimientos */}
      <section className="rounded-xl border border-white/10 bg-[#171B24] p-5 space-y-3">
        <h2 className="text-base font-medium text-white">{es.dashboard.dueListTitle}</h2>
        {sortedCards.length === 0 ? (
          <p className="text-xs text-[#94A3B8]">{es.dashboard.noCards}</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {sortedCards.map((c) => {
              const { dueDate } = resolveCardDatesForMonth(c, year, month);
              const isDone = c._total > 0 && c._paid >= c._total;
              return (
                <div
                  key={c.id}
                  className="flex items-center justify-between rounded-lg border border-white/10 bg-[#0F1218] px-4 py-2.5"
                >
                  <div className="flex items-center gap-3">
                    {isDone ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <Circle className="h-4 w-4 text-[#64748B]" />
                    )}
                    <div>
                      <p className="text-sm font-medium text-white">{c.name}</p>
                      <p className="text-xs text-[#64748B]">
                        {es.dashboard.dueDayPrefix} {dueDate.getDate()}/{dueDate.getMonth() + 1}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-medium text-white">{fmt(c._total)}</p>
                    <p className="text-[11px] text-[#94A3B8]">
                      {isDone ? es.dashboard.paidLabel : `${es.dashboard.pendingLabel}: ${fmt(c._total - c._paid)}`}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal de desglose de ingresos por miembro */}
      {showIncomeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setShowIncomeModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#171B24] p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-base font-semibold text-white">Desglose de sueldos e ingresos</h3>
                <p className="text-xs text-[#94A3B8]">
                  {es.app.monthNames[month - 1]} {year} · por miembro
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIncomeModal(false)}
                className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-white/5 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 max-h-[65vh] overflow-y-auto pr-1">
              {[
                ...(ownSalaryBreakdown &&
                (ownSalaryBreakdown.prevMonthQ2 > 0 ||
                  ownSalaryBreakdown.currentMonthQ1 > 0 ||
                  ownSalaryBreakdown.currentMonthQ2 > 0 ||
                  ownSalaryBreakdown.extras > 0)
                  ? [{ userId: 'own', ...ownSalaryBreakdown, isOwn: true }]
                  : []),
                ...sharedSalaryBreakdown.map((m) => ({ ...m, isOwn: false })),
              ].map((member) => {
                const memberAvailable = member.prevMonthQ2 + member.currentMonthQ1 + member.extras;
                return (
                  <div
                    key={member.userId}
                    className="rounded-xl border border-white/10 bg-[#0F1218] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-white">
                        {member.name}
                        {member.isOwn && (
                          <span className="ml-2 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[#CBD5E1]">
                            Vos
                          </span>
                        )}
                      </span>
                      <span className="text-sm font-semibold text-emerald-400">
                        {fmt(memberAvailable)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-[#94A3B8]">
                      <div className="flex justify-between">
                        <span>2.ª quincena ant.:</span>
                        <span className="text-[#E2E8F0]">{fmt(member.prevMonthQ2)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>1.ª quincena act.:</span>
                        <span className="text-[#E2E8F0]">{fmt(member.currentMonthQ1)}</span>
                      </div>
                      {member.extras > 0 && (
                        <div className="flex justify-between gap-2">
                          <span>
                            Extras
                            {(member.extrasWave1 ?? 0) > 0 && (member.extrasWave2 ?? 0) > 0
                              ? ' (O1/O2)'
                              : (member.extrasWave1 ?? 0) > 0
                                ? ' (Ola 1)'
                                : (member.extrasWave2 ?? 0) > 0
                                  ? ' (Ola 2)'
                                  : ''}
                            {'extrasPending' in member && (member.extrasPending ?? 0) > 0 && (
                              <span className="ml-1 text-[10px] text-amber-300/90">
                                {(member.extrasPending ?? 0) >= member.extras
                                  ? '(pend.)'
                                  : `(pend. ${fmt(member.extrasPending ?? 0)})`}
                              </span>
                            )}
                            :
                          </span>
                          <span className="shrink-0 text-[#E2E8F0]">{fmt(member.extras)}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span>2.ª quincena (próx. 1.°):</span>
                        <span className="text-sky-400">{fmt(member.currentMonthQ2)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}

              {effectivePreviousRemainder !== 0 && (
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#0F1218] px-3.5 py-2.5 text-xs">
                  <span className="text-[#94A3B8]">Resto del mes pasado</span>
                  <span className="font-medium text-white">{fmt(effectivePreviousRemainder)}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-white/10 pt-3 text-sm">
              <span className="text-[#94A3B8]">Total disponible este mes (sin Q2)</span>
              <span className="font-semibold text-emerald-400">{fmt(availableWithoutQ2)}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
