import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Clock,
  History,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { es } from '../i18n/es';
import {
  calculateHoursFromTimes,
  formatCurrency,
  getPeriodIndexForDay,
  getWorkingDaysInMonth,
  type PayPeriodType,
} from '../lib/calculations';
import {
  fetchMonotributoCategories,
  getDefaultArgentinaHolidays,
  getIibbForCategory,
  getMonthKey,
  IIBB_PROVINCES,
  isIncomeItemActiveInMonth,
  type IibbProvinceId,
  type IncomeItemRecord,
  type MonotributoCategory,
  type SalaryMonthSnapshot,
  type SalaryPeriodSettlement,
  type SideJobEntryRecord,
  type SideJobRecord,
  type WorkEntryRecord,
} from '../lib/kuotaStore';
import {
  summarizeSideJobsForWorkMonth,
  type NewSideJobEntryInput,
} from '../lib/sideJobs';
import type { AccentTheme } from '../lib/theme';
import { SideJobsSection } from './SideJobsSection';

interface SalaryViewProps {
  year: number;
  month: number;
  accent: AccentTheme;
  currency: string;
  currencyFormat: string;
  payPeriod: PayPeriodType;
  hourlyRate: number;
  defaultStartTime: string;
  defaultEndTime: string;
  includeHolidaysInAuto: boolean;
  salaryEnabled: boolean;
  onEnableSalary: () => void;
  onDisableSalary: () => void;
  onChangePayPeriod: (p: PayPeriodType) => void;
  onChangeHourlyRate: (rate: number) => void;
  onChangeDefaultTimes: (start: string, end: string) => void;
  onChangeIncludeHolidays: (include: boolean) => void;
  workEntries: WorkEntryRecord[];
  holidays: number[];
  periodSettlements: SalaryPeriodSettlement[];
  salaryHistory: Record<string, SalaryMonthSnapshot>;
  incomeItems: IncomeItemRecord[];
  sideJobs: SideJobRecord[];
  sideJobEntries: SideJobEntryRecord[];
  onSetMonthWorkEntries: (entries: WorkEntryRecord[]) => void;
  onToggleHoliday: (day: number) => void;
  onUpdatePeriodSettlement: (
    periodIndex: number,
    patch: Partial<SalaryPeriodSettlement>,
  ) => void;
  onInvoicePeriod: (periodIndex: number, finalAmount: number) => Promise<void>;
  onAddIncomeItem: (item: Omit<IncomeItemRecord, 'id'>) => void;
  onDeleteIncomeItem: (id: string) => void;
  onCreateSideJob: (job: Omit<SideJobRecord, 'id'>) => void;
  onUpdateSideJob: (job: SideJobRecord) => void;
  onAddSideJobEntry: (entry: NewSideJobEntryInput) => void;
  onUpdateSideJobEntry: (entry: SideJobEntryRecord) => void;
  onToggleSideJobCollected: (id: string) => void;
  onDeleteSideJobEntry: (id: string) => void;
  onNavigateMonth: (year: number, month: number) => void;
}

const WEEKDAYS_MON_FIRST = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

export function SalaryView({
  year,
  month,
  accent,
  currency,
  currencyFormat,
  payPeriod,
  hourlyRate,
  defaultStartTime,
  defaultEndTime,
  includeHolidaysInAuto,
  salaryEnabled,
  onEnableSalary,
  onDisableSalary,
  onChangePayPeriod,
  onChangeHourlyRate,
  onChangeDefaultTimes,
  onChangeIncludeHolidays,
  workEntries,
  holidays,
  periodSettlements,
  salaryHistory,
  incomeItems,
  sideJobs,
  sideJobEntries,
  onSetMonthWorkEntries,
  onToggleHoliday,
  onUpdatePeriodSettlement,
  onInvoicePeriod,
  onAddIncomeItem,
  onDeleteIncomeItem,
  onCreateSideJob,
  onUpdateSideJob,
  onAddSideJobEntry,
  onUpdateSideJobEntry,
  onToggleSideJobCollected,
  onDeleteSideJobEntry,
  onNavigateMonth,
}: SalaryViewProps) {
  const fmt = (v: number, cur = currency) => formatCurrency(v, cur, currencyFormat);
  const now = new Date();
  const currentKey = getMonthKey(now.getFullYear(), now.getMonth() + 1);
  const viewingKey = getMonthKey(year, month);
  const isFutureMonth =
    year * 12 + month > now.getFullYear() * 12 + (now.getMonth() + 1);
  const isHistoricalClosed = Boolean(salaryHistory[viewingKey]);

  // Modals (hidden by default)
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [invoicingPeriod, setInvoicingPeriod] = useState<number | null>(null);

  // Simulation local state for future months
  const [simEntries, setSimEntries] = useState<WorkEntryRecord[] | null>(null);
  const [simHolidays, setSimHolidays] = useState<number[] | null>(null);
  const [simRates, setSimRates] = useState<Record<number, number>>({});

  useEffect(() => {
    if (isFutureMonth) {
      const defHols = holidays.length > 0 ? holidays : getDefaultArgentinaHolidays(month);
      setSimHolidays(defHols);
      if (workEntries.length === 0) {
        const hrs = calculateHoursFromTimes(defaultStartTime, defaultEndTime) || 10;
        const wDays = getWorkingDaysInMonth(year, month, defHols);
        setSimEntries(
          wDays.map((d) => ({
            id: `sim-${viewingKey}-${d}`,
            day: d,
            inTime: defaultStartTime,
            outTime: defaultEndTime,
            hours: hrs,
            notes: '',
          })),
        );
      } else {
        setSimEntries(workEntries);
      }
      setSimRates({});
    } else {
      setSimEntries(null);
      setSimHolidays(null);
      setSimRates({});
    }
  }, [isFutureMonth, viewingKey, year, month, defaultStartTime, defaultEndTime, holidays, workEntries]);

  const activeEntries = isFutureMonth && simEntries ? simEntries : workEntries;
  const activeHolidays = isFutureMonth && simHolidays ? simHolidays : holidays;

  // Day editor state
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [dayIn, setDayIn] = useState(defaultStartTime);
  const [dayOut, setDayOut] = useState(defaultEndTime);
  const [dayHours, setDayHours] = useState('10');
  const [dayNotes, setDayNotes] = useState('');

  // Inline additional item state per period (Manual vs Monotributo automático)
  const [addingItemPeriod, setAddingItemPeriod] = useState<number | null>(null);
  const [addKind, setAddKind] = useState<'manual' | 'monotributo'>('manual');
  const [newItemName, setNewItemName] = useState('');
  const [newItemMode, setNewItemMode] = useState<'fixed' | 'percent'>('fixed');
  const [newItemVal, setNewItemVal] = useState('');
  const [monoCats, setMonoCats] = useState<MonotributoCategory[]>([]);
  const [selectedMonoCat, setSelectedMonoCat] = useState('B');
  const [selectedIibbProv, setSelectedIibbProv] = useState<IibbProvinceId>('arba_servicios');
  const [monoLoading, setMonoLoading] = useState(false);
  // Quincena bajo el mouse para resaltar/sombrear días del calendario
  const [hoveredPeriod, setHoveredPeriod] = useState<number | null>(null);

  useEffect(() => {
    if (addKind !== 'monotributo' || monoCats.length > 0) return;
    let cancelled = false;
    setMonoLoading(true);
    fetchMonotributoCategories().then((cats) => {
      if (cancelled) return;
      setMonoCats(cats);
      setMonoLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [addKind, monoCats.length]);

  const activeMonthIncomeItems = useMemo(
    () => incomeItems.filter((ii) => isIncomeItemActiveInMonth(ii, year, month)),
    [incomeItems, year, month],
  );

  const workMonthSideJobs = useMemo(
    () => summarizeSideJobsForWorkMonth(sideJobEntries, viewingKey, currency, payPeriod),
    [sideJobEntries, viewingKey, currency, payPeriod],
  );

  const daysInMonth = new Date(year, month, 0).getDate();
  const firstDowMonFirst = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const periodCount = payPeriod === 'monthly' ? 1 : payPeriod === 'biweekly' ? 2 : Math.ceil(daysInMonth / 7);

  const periodRows = useMemo(() => {
    return Array.from({ length: periodCount }, (_, idx) => {
      const pIdx = idx + 1;
      const settlement = periodSettlements.find((s) => s.periodIndex === pIdx) ?? {
        periodIndex: pIdx,
        hourlyRate,
        extrasAmount: 0,
        invoiced: false,
        invoicedAmount: null,
        invoicedAt: null,
        extrasCollected: false,
        extrasCollectedAt: null,
      };
      const effectiveRate =
        isFutureMonth && simRates[pIdx] !== undefined ? simRates[pIdx] : settlement.hourlyRate;
      const pEntries = activeEntries.filter((e) => getPeriodIndexForDay(e.day, payPeriod) === pIdx);
      const hours = pEntries.reduce((acc, e) => acc + e.hours, 0);
      const basePay = hours * effectiveRate;
      const items = activeMonthIncomeItems.filter((ii) =>
        payPeriod === 'monthly' ? true : ii.quincena === pIdx || (pIdx > 2 && ii.quincena === 1),
      );
      const itemsTotal = items.reduce(
        (acc, ii) => acc + (ii.mode === 'fixed' ? ii.value : (basePay * ii.value) / 100),
        0,
      );
      const totalToInvoice = basePay + itemsTotal;
      const periodExtras = workMonthSideJobs.byPeriod[pIdx];
      const extrasCollected = periodExtras?.profileCurrency.collected ?? 0;
      const extrasPending = periodExtras?.profileCurrency.pending ?? 0;
      const extrasTotal = periodExtras?.profileCurrency.total ?? 0;
      const extrasForeign = periodExtras?.foreignCurrencies ?? [];
      const totalWithExtras = totalToInvoice + extrasTotal;
      const label =
        payPeriod === 'monthly'
          ? 'Mes completo'
          : payPeriod === 'biweekly'
            ? pIdx === 1
              ? '1ª Quincena (1–15)'
              : '2ª Quincena (16–fin)'
            : `Semana ${pIdx}`;

      return {
        pIdx,
        label,
        settlement,
        effectiveRate,
        hours,
        basePay,
        items,
        itemsTotal,
        totalToInvoice,
        extrasCollected,
        extrasPending,
        extrasTotal,
        extrasForeign,
        totalWithExtras,
      };
    });
  }, [
    periodCount,
    periodSettlements,
    hourlyRate,
    isFutureMonth,
    simRates,
    activeEntries,
    payPeriod,
    activeMonthIncomeItems,
    workMonthSideJobs,
  ]);

  const monthTotalHours = periodRows.reduce((acc, r) => acc + r.hours, 0);
  const monthTotalToInvoice = periodRows.reduce((acc, r) => acc + r.totalToInvoice, 0);
  const monthExtrasCollected = workMonthSideJobs.profileCurrency.collected;
  const monthExtrasPending = workMonthSideJobs.profileCurrency.pending;
  const monthExtrasTotal = workMonthSideJobs.profileCurrency.total;
  const monthExtrasForeign = workMonthSideJobs.foreignCurrencies;
  const monthTotalWithExtras = monthTotalToInvoice + monthExtrasTotal;

  const openDayEditor = (day: number) => {
    const existing = activeEntries.find((e) => e.day === day);
    setSelectedDay(day);
    if (existing) {
      setDayIn(existing.inTime);
      setDayOut(existing.outTime);
      setDayHours(String(existing.hours));
      setDayNotes(existing.notes);
    } else {
      setDayIn(defaultStartTime);
      setDayOut(defaultEndTime);
      setDayHours(String(calculateHoursFromTimes(defaultStartTime, defaultEndTime) || 10));
      setDayNotes('');
    }
  };

  const saveDayEntry = () => {
    if (selectedDay === null) return;
    const hrs = Number(dayHours) || 0;
    const nextEntry: WorkEntryRecord = {
      id: `w-${viewingKey}-${selectedDay}`,
      day: selectedDay,
      inTime: dayIn,
      outTime: dayOut,
      hours: hrs,
      notes: dayNotes.trim(),
    };
    const nextList = [...activeEntries.filter((e) => e.day !== selectedDay), nextEntry].sort(
      (a, b) => a.day - b.day,
    );
    if (isFutureMonth) {
      setSimEntries(nextList);
    }
    onSetMonthWorkEntries(nextList);
    setSelectedDay(null);
  };

  const removeDayEntry = (day: number) => {
    const nextList = activeEntries.filter((e) => e.day !== day);
    if (isFutureMonth) {
      setSimEntries(nextList);
    }
    onSetMonthWorkEntries(nextList);
    setSelectedDay(null);
  };

  const handleLoadWorkingDays = () => {
    const hrs = calculateHoursFromTimes(defaultStartTime, defaultEndTime) || 10;
    const excluded = includeHolidaysInAuto ? [] : activeHolidays;
    const wDays = getWorkingDaysInMonth(year, month, excluded);
    const nextList: WorkEntryRecord[] = wDays.map((d) => {
      const prev = activeEntries.find((e) => e.day === d);
      return (
        prev ?? {
          id: `w-${viewingKey}-${d}`,
          day: d,
          inTime: defaultStartTime,
          outTime: defaultEndTime,
          hours: hrs,
          notes: '',
        }
      );
    });
    if (isFutureMonth) {
      setSimEntries(nextList);
    }
    onSetMonthWorkEntries(nextList);
  };

  const handleToggleHolidayClick = (day: number) => {
    if (isFutureMonth) {
      const current = simHolidays ?? [];
      const exists = current.includes(day);
      const nextHols = exists ? current.filter((d) => d !== day) : [...current, day];
      setSimHolidays(nextHols);
      if (!exists) {
        setSimEntries((prev) => (prev ? prev.filter((e) => e.day !== day) : prev));
      }
    }
    onToggleHoliday(day);
  };

  const handleAddInlineItem = (pIdx: number, e: FormEvent) => {
    e.preventDefault();
    if (addKind === 'monotributo') {
      const cat = monoCats.find((c) => c.categoria === selectedMonoCat);
      if (!cat || cat.total <= 0) return;
      const iibb = getIibbForCategory(selectedIibbProv, cat.categoria);
      const totalWithIibb = Math.round((cat.total + iibb) * 100) / 100;
      onAddIncomeItem({
        name: iibb > 0 ? `Monotributo Cat. ${cat.categoria} + IIBB` : `Monotributo Cat. ${cat.categoria}`,
        mode: 'fixed',
        value: totalWithIibb,
        isDefault: true,
        quincena: pIdx === 2 ? 2 : 1,
        effectiveYear: year,
        effectiveMonth: month,
        endedAtKey: null,
      });
      setAddingItemPeriod(null);
      return;
    }

    const val = Number(newItemVal);
    if (!newItemName.trim() || !Number.isFinite(val)) return;
    onAddIncomeItem({
      name: newItemName.trim(),
      mode: newItemMode,
      value: val,
      isDefault: false,
      quincena: pIdx === 2 ? 2 : 1,
      effectiveYear: year,
      effectiveMonth: month,
      endedAtKey: null,
    });
    setNewItemName('');
    setNewItemVal('');
    setAddingItemPeriod(null);
  };

  const nextMonthDate = new Date(year, month, 1);

  const sideJobsBlock = (
    <SideJobsSection
      year={year}
      month={month}
      accent={accent}
      currency={currency}
      currencyFormat={currencyFormat}
      payPeriod={payPeriod}
      sideJobs={sideJobs}
      sideJobEntries={sideJobEntries}
      onCreateSideJob={onCreateSideJob}
      onUpdateSideJob={onUpdateSideJob}
      onAddSideJobEntry={onAddSideJobEntry}
      onUpdateSideJobEntry={onUpdateSideJobEntry}
      onToggleSideJobCollected={onToggleSideJobCollected}
      onDeleteSideJobEntry={onDeleteSideJobEntry}
    />
  );

  if (!salaryEnabled && workEntries.length === 0) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="rounded-2xl border border-white/10 bg-[#171B24] p-6 text-center space-y-4">
          <Clock className="mx-auto h-8 w-8 text-[#94A3B8]" />
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-white">Control de sueldo desactivado</h1>
            <p className="text-xs text-[#94A3B8]">
              Si trabajás por horas, quincenas o sueldo mensual, habilitá este módulo para llevar tu calendario y facturación. Igual podés cargar tus trabajos aparte abajo.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              onEnableSalary();
              handleLoadWorkingDays();
            }}
            className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white"
            style={{ backgroundColor: accent.hex }}
          >
            <Plus className="h-4 w-4" />
            Habilitar módulo de sueldo
          </button>
        </div>

        {sideJobsBlock}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Header compacto con Historial (modal) + Configurar (modal) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-lg font-semibold text-white">{es.salary.title}</h1>
          {isFutureMonth ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 text-[11px] text-amber-300">
              <Sparkles className="h-3 w-3" />
              Simulación · no guarda en histórico
            </span>
          ) : isHistoricalClosed ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] text-emerald-300">
              <History className="h-3 w-3" />
              Guardado en histórico
            </span>
          ) : (
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[11px] text-[#94A3B8]">
              {currentKey === viewingKey ? 'Mes en curso' : 'Histórico editable'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowHistoryModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-[#CBD5E1] hover:text-white"
          >
            <History className="h-3.5 w-3.5" />
            Historial
          </button>
          <button
            type="button"
            onClick={() => setShowConfigModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-[#CBD5E1] hover:text-white"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Configurar
          </button>
        </div>
      </div>

      {/* Cuerpo principal: Calendario (izq) + Quincenas y Trabajos aparte en fila (der) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
        {/* Calendario compacto */}
        <section className="min-w-0 lg:col-span-7 rounded-xl border border-white/10 bg-[#171B24] p-2.5 sm:p-3 space-y-2">
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center text-[11px] font-medium text-[#94A3B8]">
            {WEEKDAYS_MON_FIRST.map((w) => (
              <div key={w} className="py-0.5">
                {w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {Array.from({ length: firstDowMonFirst }).map((_, i) => (
              <div key={`empty-${i}`} className="h-[60px] sm:h-[70px] rounded-lg bg-[#0F1218]/40" />
            ))}

            {Array.from({ length: daysInMonth }, (_, i) => {
              const day = i + 1;
              const dow = new Date(year, month - 1, day).getDay();
              const isWeekend = dow === 0 || dow === 6;
              const isHoliday = activeHolidays.includes(day);
              const entry = activeEntries.find((e) => e.day === day);
              const pIdx = getPeriodIndexForDay(day, payPeriod);
              const isSelected = selectedDay === day;

              // Resaltar/sombrear días según la quincena bajo el mouse
              const periodClass =
                hoveredPeriod === null
                  ? ''
                  : hoveredPeriod === pIdx
                    ? 'border-amber-400 bg-[#16213E]'
                    : 'opacity-50 border-white/5';

              return (
                <div
                  key={day}
                  onClick={() => openDayEditor(day)}
                  className={`group relative flex h-[60px] sm:h-[70px] min-w-0 overflow-hidden cursor-pointer flex-col justify-between rounded-lg border p-1 sm:p-1.5 transition ${
                    isSelected
                      ? 'border-white bg-white/10'
                      : isHoliday
                        ? 'border-rose-500/40 bg-rose-950/20'
                        : entry
                          ? 'border-white/15 bg-[#0F1218] hover:border-white/30'
                          : isWeekend
                            ? 'border-white/5 bg-[#0F1218]/40 opacity-60'
                            : 'border-white/10 bg-[#0F1218]/80 hover:border-white/25'
                  } ${periodClass}`}
                >
                  <div className="flex items-center justify-between gap-0.5">
                    <span className={`text-xs font-semibold ${isHoliday ? 'text-rose-300' : 'text-white'}`}>
                      {day}
                    </span>
                    <div className="flex items-center gap-0.5">
                      <span className="hidden sm:inline rounded bg-white/5 px-1 text-[9px] text-[#64748B]">
                        {payPeriod === 'biweekly' ? `Q${pIdx}` : payPeriod === 'weekly' ? `S${pIdx}` : 'M'}
                      </span>
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          handleToggleHolidayClick(day);
                        }}
                        title={isHoliday ? 'Quitar feriado' : 'Marcar feriado'}
                        className={`rounded px-1 text-[9px] ${
                          isHoliday
                            ? 'bg-rose-500/30 text-rose-200'
                            : 'opacity-0 group-hover:opacity-100 bg-white/10 text-[#94A3B8]'
                        }`}
                      >
                        F
                      </button>
                    </div>
                  </div>

                  {entry ? (
                    <div className="flex items-baseline justify-between gap-1 min-w-0">
                      <span className="text-[11px] sm:text-xs font-bold text-emerald-400">{entry.hours}h</span>
                      <span className="hidden sm:inline truncate text-[9px] text-[#94A3B8]">
                        {isHoliday ? 'Feriado' : `${entry.inTime?.slice(0, 2) ?? '--'}–${entry.outTime?.slice(0, 2) ?? '--'}`}
                      </span>
                    </div>
                  ) : isHoliday ? (
                    <span className="truncate text-[9px] sm:text-[10px] font-medium text-rose-300">Feriado</span>
                  ) : (
                    <span className="text-[10px] text-[#475569]">—</span>
                  )}
                </div>
              );
            })}
          </div>

          {selectedDay !== null && (
            <div className="rounded-lg border border-white/15 bg-[#0F1218] p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">
                  Día {selectedDay} de {es.app.monthNames[month - 1]}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleHolidayClick(selectedDay)}
                    className="rounded border border-rose-500/30 px-2 py-0.5 text-[10px] text-rose-300"
                  >
                    {activeHolidays.includes(selectedDay) ? 'Quitar feriado' : 'Feriado'}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeDayEntry(selectedDay)}
                    className="text-rose-400 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <input
                  type="time"
                  value={dayIn}
                  onChange={(e) => {
                    setDayIn(e.target.value);
                    setDayHours(String(calculateHoursFromTimes(e.target.value, dayOut)));
                  }}
                  className="h-8 rounded border border-white/10 bg-[#171B24] px-2 text-xs text-white [color-scheme:dark]"
                />
                <input
                  type="time"
                  value={dayOut}
                  onChange={(e) => {
                    setDayOut(e.target.value);
                    setDayHours(String(calculateHoursFromTimes(dayIn, e.target.value)));
                  }}
                  className="h-8 rounded border border-white/10 bg-[#171B24] px-2 text-xs text-white [color-scheme:dark]"
                />
                <input
                  type="number"
                  step="0.5"
                  value={dayHours}
                  onChange={(e) => setDayHours(e.target.value)}
                  className="h-8 rounded border border-white/10 bg-[#171B24] px-2 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={saveDayEntry}
                  className="h-8 rounded px-2 text-xs font-medium text-white"
                  style={{ backgroundColor: accent.hex }}
                >
                  {es.app.save}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Columna derecha compacta: Facturaciones + Trabajos aparte en fila */}
        <aside className="min-w-0 lg:col-span-5 space-y-3">
          {periodRows.map((row) => (
            <div
              key={row.pIdx}
              className={`rounded-xl border border-white/10 bg-[#171B24] p-3 space-y-2 transition ${
                hoveredPeriod !== null && hoveredPeriod === row.pIdx
                  ? 'border-amber-400 bg-[#16213E]'
                  : hoveredPeriod !== null
                    ? 'opacity-50 border-white/5'
                    : ''
              }`}
              onMouseEnter={() => setHoveredPeriod(row.pIdx)}
              onMouseLeave={() => setHoveredPeriod(null)}
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
                <h2 className="text-xs font-semibold text-white">{row.label}</h2>
                <div className="flex items-center gap-1">
                  <span className="text-[10px] text-[#94A3B8]">$/h:</span>
                  <input
                    type="number"
                    value={row.effectiveRate}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 0;
                      if (isFutureMonth) {
                        setSimRates((prev) => ({ ...prev, [row.pIdx]: val }));
                      } else {
                        onUpdatePeriodSettlement(row.pIdx, { hourlyRate: val });
                        onChangeHourlyRate(val);
                      }
                    }}
                    className="w-20 rounded border border-white/10 bg-[#0F1218] px-1.5 py-0.5 text-right text-xs text-white"
                  />
                </div>
              </div>

              <div className="space-y-1 text-xs">
                <div className="flex items-center justify-between text-[#E2E8F0]">
                  <span>
                    <Clock className="mr-1 inline h-3 w-3 text-[#94A3B8]" />
                    {row.hours} hs × {fmt(row.effectiveRate)}
                  </span>
                  <span className="font-mono font-medium">{fmt(row.basePay)}</span>
                </div>

                {row.items.map((ii) => {
                  const val = ii.mode === 'fixed' ? ii.value : (row.basePay * ii.value) / 100;
                  return (
                    <div key={ii.id} className="flex items-center justify-between text-[#CBD5E1]">
                      <div className="flex items-center gap-1.5">
                        <span>
                          + {ii.name} {ii.mode === 'percent' ? `(${ii.value}%)` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteIncomeItem(ii.id)}
                          className="text-rose-400/70 hover:text-rose-300"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <span className="font-mono">{fmt(val)}</span>
                    </div>
                  );
                })}

                {addingItemPeriod === row.pIdx ? (
                  <form onSubmit={(e) => handleAddInlineItem(row.pIdx, e)} className="space-y-1.5 rounded-lg border border-white/10 bg-[#0F1218] p-2 mt-1">
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setAddKind('manual')}
                        className={`flex-1 rounded px-2 py-0.5 text-[10px] font-medium ${
                          addKind === 'manual' ? 'bg-white/15 text-white' : 'text-[#94A3B8]'
                        }`}
                      >
                        Manual
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddKind('monotributo')}
                        className={`flex-1 rounded px-2 py-0.5 text-[10px] font-medium ${
                          addKind === 'monotributo' ? 'bg-white/15 text-white' : 'text-[#94A3B8]'
                        }`}
                      >
                        Monotributo (auto)
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingItemPeriod(null)}
                        className="px-1 text-[#94A3B8] hover:text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>

                    {addKind === 'monotributo' ? (
                      <div className="space-y-1">
                        {monoLoading ? (
                          <span className="text-[10px] text-[#94A3B8]">Consultando ARCA...</span>
                        ) : (
                          <>
                            <select
                              value={selectedIibbProv}
                              onChange={(e) => setSelectedIibbProv(e.target.value as IibbProvinceId)}
                              className="w-full rounded border border-white/10 bg-[#171B24] px-2 py-1 text-[11px] text-white"
                            >
                              {IIBB_PROVINCES.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.label}
                                </option>
                              ))}
                            </select>
                            <div className="flex gap-1">
                              <select
                                value={selectedMonoCat}
                                onChange={(e) => setSelectedMonoCat(e.target.value)}
                                className="flex-1 rounded border border-white/10 bg-[#171B24] px-2 py-1 text-[11px] text-white"
                              >
                                {monoCats.map((c) => {
                                  const iibb = getIibbForCategory(selectedIibbProv, c.categoria);
                                  return (
                                    <option key={c.categoria} value={c.categoria}>
                                      Cat. {c.categoria} — {fmt(c.total + iibb)}
                                    </option>
                                  );
                                })}
                              </select>
                              <button
                                type="submit"
                                disabled={monoCats.length === 0}
                                className="rounded px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-50"
                                style={{ backgroundColor: accent.hex }}
                              >
                                OK
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="flex gap-1">
                        <input
                          value={newItemName}
                          onChange={(e) => setNewItemName(e.target.value)}
                          placeholder="Concepto"
                          className="flex-1 rounded border border-white/10 bg-[#171B24] px-2 py-1 text-[11px] text-white"
                        />
                        <select
                          value={newItemMode}
                          onChange={(e) => setNewItemMode(e.target.value as 'fixed' | 'percent')}
                          className="rounded border border-white/10 bg-[#171B24] px-1 py-1 text-[11px] text-white"
                        >
                          <option value="fixed">$</option>
                          <option value="percent">%</option>
                        </select>
                        <input
                          type="number"
                          step="0.01"
                          value={newItemVal}
                          onChange={(e) => setNewItemVal(e.target.value)}
                          placeholder="0"
                          className="w-16 rounded border border-white/10 bg-[#171B24] px-2 py-1 text-[11px] text-white"
                        />
                        <button
                          type="submit"
                          className="rounded px-2 py-1 text-[11px] font-medium text-white"
                          style={{ backgroundColor: accent.hex }}
                        >
                          OK
                        </button>
                      </div>
                    )}
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAddingItemPeriod(row.pIdx)}
                    className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8] hover:text-white"
                  >
                    <Plus className="h-3 w-3" /> Agregar adicional
                  </button>
                )}

                <div className="border-t border-white/10 pt-2 flex items-center justify-between gap-2 text-xs font-semibold text-white">
                  <span>Total a facturar</span>
                  <span className="shrink-0 font-mono tabular-nums">{fmt(row.totalToInvoice)}</span>
                </div>

                {(row.extrasTotal > 0 || row.extrasForeign.length > 0) && (
                  <div className="mt-2 rounded-lg border border-white/10 bg-[#0F1218] px-2.5 py-2 space-y-1.5">
                    {row.extrasTotal > 0 && (
                      <>
                        <div className="flex items-start justify-between gap-2 text-[11px]">
                          <div className="min-w-0 leading-snug">
                            <span className="text-[#CBD5E1]">{es.salary.periodExtrasLabel}</span>
                            <span className="ml-1.5 text-[10px] text-[#94A3B8]">
                              (
                              {row.extrasCollected > 0 && row.extrasPending > 0
                                ? `Cob. ${fmt(row.extrasCollected)} · Pend. ${fmt(row.extrasPending)}`
                                : row.extrasCollected > 0
                                  ? es.salary.sideJobCollectedLabel
                                  : 'Pendiente'}
                              )
                            </span>
                          </div>
                          <span
                            className={`shrink-0 font-mono tabular-nums font-medium ${
                              row.extrasPending > 0 && row.extrasCollected === 0
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                            }`}
                          >
                            +{fmt(row.extrasTotal)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-1.5 text-[11px] font-semibold text-emerald-300">
                          <span>
                            {payPeriod === 'biweekly'
                              ? es.salary.periodTotalWithExtras
                              : es.salary.periodTotalWithExtrasGeneric}
                          </span>
                          <span className="shrink-0 font-mono tabular-nums">
                            {fmt(row.totalWithExtras)}
                          </span>
                        </div>
                      </>
                    )}
                    {row.extrasForeign.map((fx) => (
                      <div
                        key={fx.currency}
                        className="flex items-center justify-between gap-2 text-[10px] text-sky-300"
                      >
                        <span className="min-w-0 truncate">
                          {es.salary.periodExtrasLabel} {fx.currency}
                        </span>
                        <span className="shrink-0 font-mono tabular-nums">
                          {fx.collected > 0 ? `Cob. ${fmt(fx.collected, fx.currency)}` : ''}
                          {fx.collected > 0 && fx.pending > 0 ? ' · ' : ''}
                          {fx.pending > 0 ? `Pend. ${fmt(fx.pending, fx.currency)}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {!isFutureMonth && (
                <button
                  type="button"
                  disabled={invoicingPeriod === row.pIdx}
                  onClick={async () => {
                    if (invoicingPeriod !== null) return;
                    setInvoicingPeriod(row.pIdx);
                    try {
                      await onInvoicePeriod(row.pIdx, row.totalToInvoice);
                    } finally {
                      setInvoicingPeriod(null);
                    }
                  }}
                  className={`w-full flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition disabled:opacity-60 ${
                    row.settlement.invoiced
                      ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'text-white'
                  }`}
                  style={!row.settlement.invoiced ? { backgroundColor: accent.hex } : undefined}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {invoicingPeriod === row.pIdx
                    ? 'Guardando...'
                    : row.settlement.invoiced
                      ? `Facturado (${fmt(row.settlement.invoicedAmount ?? row.totalToInvoice)})`
                      : `Facturar ${fmt(row.totalToInvoice)}`}
                </button>
              )}
            </div>
          ))}

          {/* Trabajos extras abajo de las facturaciones */}
          {sideJobsBlock}

          {/* Resumen mensual */}
          <section
            aria-label={es.salary.monthSummaryTitle}
            className="rounded-xl border border-white/10 bg-[#171B24] p-3.5 space-y-2 text-xs"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
              <h2 className="text-xs font-semibold text-white">{es.salary.monthSummaryTitle}</h2>
              <span className="text-[11px] text-[#94A3B8] tabular-nums">{monthTotalHours} hs</span>
            </div>

            <div className="flex items-center justify-between gap-2 text-[#E2E8F0]">
              <span>{es.salary.monthSummaryToInvoice}</span>
              <span className="shrink-0 font-mono tabular-nums font-semibold text-white">
                {fmt(monthTotalToInvoice)}
              </span>
            </div>

            {monthExtrasTotal > 0 && (
              <>
                <div className="flex items-start justify-between gap-2 text-[#CBD5E1]">
                  <div className="min-w-0 leading-snug">
                    <span>{es.salary.summarySideJobs}</span>
                    <span className="ml-1.5 text-[10px] text-[#94A3B8]">
                      (
                      {monthExtrasCollected > 0 && monthExtrasPending > 0
                        ? `Cob. ${fmt(monthExtrasCollected)} · Pend. ${fmt(monthExtrasPending)}`
                        : monthExtrasCollected > 0
                          ? es.salary.sideJobCollectedLabel
                          : 'Pendiente'}
                      )
                    </span>
                  </div>
                  <span
                    className={`shrink-0 font-mono tabular-nums font-medium ${
                      monthExtrasPending > 0 && monthExtrasCollected === 0
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                    }`}
                  >
                    +{fmt(monthExtrasTotal)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2 font-semibold text-emerald-300">
                  <span>{es.salary.monthSummaryTotalWithExtras}</span>
                  <span className="shrink-0 font-mono tabular-nums">
                    {fmt(monthTotalWithExtras)}
                  </span>
                </div>
              </>
            )}

            {monthExtrasForeign.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {monthExtrasForeign.map((fx) => (
                  <span
                    key={fx.currency}
                    className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-200 tabular-nums"
                  >
                    {fx.currency}: {fx.collected > 0 ? `Cob. ${fmt(fx.collected, fx.currency)}` : ''}
                    {fx.collected > 0 && fx.pending > 0 ? ' · ' : ''}
                    {fx.pending > 0 ? `Pend. ${fmt(fx.pending, fx.currency)}` : ''}
                  </span>
                ))}
              </div>
            )}
          </section>

          {!isFutureMonth && periodRows.some((r) => r.settlement.invoiced) && (
            <button
              type="button"
              onClick={() =>
                onNavigateMonth(nextMonthDate.getFullYear(), nextMonthDate.getMonth() + 1)
              }
              className="w-full rounded-lg border border-sky-500/30 bg-sky-500/10 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20"
            >
              Ver proyección de {es.app.monthNames[nextMonthDate.getMonth()]} →
            </button>
          )}
        </aside>
      </div>

      {/* Modal Configurar Sueldo */}
      {showConfigModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#171B24] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Configuración de sueldo</h3>
              <button
                type="button"
                onClick={() => setShowConfigModal(false)}
                className="text-[#94A3B8] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-[#94A3B8]">{es.salary.payPeriodLabel}</label>
                <select
                  value={payPeriod}
                  onChange={(e) => onChangePayPeriod(e.target.value as PayPeriodType)}
                  className="w-full rounded-lg border border-white/10 bg-[#0F1218] px-3 py-2 text-sm text-white"
                >
                  <option value="biweekly">{es.salary.periods.biweekly}</option>
                  <option value="weekly">{es.salary.periods.weekly}</option>
                  <option value="monthly">{es.salary.periods.monthly}</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs text-[#94A3B8]">Precio hora base</label>
                <input
                  type="number"
                  value={hourlyRate}
                  onChange={(e) => onChangeHourlyRate(Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-white/10 bg-[#0F1218] px-3 py-2 text-sm text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-[#94A3B8]">Horario habitual</label>
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    value={defaultStartTime}
                    onChange={(e) => onChangeDefaultTimes(e.target.value, defaultEndTime)}
                    className="flex-1 rounded-lg border border-white/10 bg-[#0F1218] px-3 py-2 text-sm text-white [color-scheme:dark]"
                  />
                  <span className="text-xs text-[#64748B]">a</span>
                  <input
                    type="time"
                    value={defaultEndTime}
                    onChange={(e) => onChangeDefaultTimes(defaultStartTime, e.target.value)}
                    className="flex-1 rounded-lg border border-white/10 bg-[#0F1218] px-3 py-2 text-sm text-white [color-scheme:dark]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 pt-1 text-xs text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeHolidaysInAuto}
                  onChange={(e) => onChangeIncludeHolidays(e.target.checked)}
                  className="rounded border-white/20 bg-[#0F1218]"
                />
                Incluir feriados en la carga automática de horas
              </label>
            </div>

            <div className="flex items-center justify-between pt-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    handleLoadWorkingDays();
                    setShowConfigModal(false);
                  }}
                  className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white hover:bg-white/10"
                >
                  Recargar días hábiles
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDisableSalary();
                    setShowConfigModal(false);
                  }}
                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
                >
                  Desactivar
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowConfigModal(false)}
                className="rounded-lg px-4 py-1.5 text-xs font-medium text-white"
                style={{ backgroundColor: accent.hex }}
              >
                Listo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Histórico de Facturaciones */}
      {showHistoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#171B24] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Histórico de facturaciones</h3>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="text-[#94A3B8] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {Object.keys(salaryHistory).length === 0 ? (
              <p className="text-xs text-[#94A3B8]">
                Todavía no hay períodos facturados guardados en el histórico.
              </p>
            ) : (
              <div className="max-h-80 overflow-y-auto space-y-2 text-xs">
                {Object.values(salaryHistory)
                  .sort((a, b) => b.monthKey.localeCompare(a.monthKey))
                  .map((snap) => (
                    <div
                      key={snap.monthKey}
                      className="flex items-center justify-between rounded-lg border border-white/10 bg-[#0F1218] px-3 py-2.5"
                    >
                      <div>
                        <p className="font-medium text-white">{snap.monthKey}</p>
                        <p className="text-[11px] text-[#64748B]">{snap.totalHours} hs facturadas</p>
                      </div>
                      <p className="font-semibold text-emerald-400">{fmt(snap.totalInvoiced)}</p>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
