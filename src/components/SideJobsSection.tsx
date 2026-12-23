import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  Briefcase,
  Check,
  Pencil,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { es } from '../i18n/es';
import { formatCurrency, type PayPeriodType } from '../lib/calculations';
import {
  getMonthKey,
  type SideJobEntryRecord,
  type SideJobPayFrequency,
  type SideJobRecord,
} from '../lib/kuotaStore';
import {
  computeExpectedPayDate,
  DEFAULT_SIDE_JOB_NAME,
  getEffectiveSideJobPayDate,
  getEffectiveSideJobWorkDate,
  getSideJobSalaryPeriodIndex,
  getSideJobWave,
  isSideJobEntryInWorkMonth,
  summarizeSideJobsForWorkMonth,
  type NewSideJobEntryInput,
} from '../lib/sideJobs';
import type { AccentTheme } from '../lib/theme';

export interface SideJobsSectionProps {
  year: number;
  month: number;
  accent: AccentTheme;
  currency: string;
  currencyFormat: string;
  payPeriod?: PayPeriodType;
  sideJobs: SideJobRecord[];
  sideJobEntries: SideJobEntryRecord[];
  onCreateSideJob: (job: Omit<SideJobRecord, 'id'>) => void;
  onUpdateSideJob: (job: SideJobRecord) => void;
  onAddSideJobEntry: (entry: NewSideJobEntryInput) => void;
  onUpdateSideJobEntry: (entry: SideJobEntryRecord) => void;
  onToggleSideJobCollected: (id: string) => void;
  onDeleteSideJobEntry: (id: string) => void;
}

type EntryFilter = 'month' | 'pending' | 'all';

const SHORT_MONTHS_ES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
] as const;

function getShortMonthAbbr(iso: string | null | undefined): string {
  if (!iso || iso.length < 7) return '';
  const m = Number(iso.slice(5, 7));
  if (!Number.isFinite(m) || m < 1 || m > 12) return '';
  return SHORT_MONTHS_ES[m - 1] ?? '';
}

function formatWaveBadgeLabel(
  workDate: string | null | undefined,
  payDate: string | null | undefined,
): string {
  const effPay = payDate || workDate || '';
  const wave = getSideJobWave(effPay);
  const base = wave === 1 ? es.salary.sideJobWave1Badge : es.salary.sideJobWave2Badge;
  const workMonth = (workDate || effPay).slice(0, 7);
  const payMonth = effPay.slice(0, 7);
  if (workMonth && payMonth && workMonth !== payMonth) {
    const abbr = getShortMonthAbbr(effPay);
    return abbr ? `${base} ${abbr}` : base;
  }
  return base;
}

function formatSalaryPeriodBadge(periodIndex: number, payPeriod: PayPeriodType): string {
  if (payPeriod === 'biweekly') {
    return periodIndex === 1 ? '1ª Q' : '2ª Q';
  }
  if (payPeriod === 'weekly') {
    return `S${periodIndex}`;
  }
  return 'Mes';
}

function getTodayLocalIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getDefaultEntryDate(year: number, month: number): string {
  const now = new Date();
  if (year === now.getFullYear() && month === now.getMonth() + 1) {
    return getTodayLocalIso();
  }
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso || iso.length < 10) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  if (!y || !m || !d) return iso;
  return `${d}/${m}`;
}

function getPreset1stThisMonth(baseIso: string): string {
  const ref = baseIso && baseIso.length >= 7 ? baseIso : getTodayLocalIso();
  return `${ref.slice(0, 7)}-01`;
}

function getPreset16th(baseIso: string): string {
  const ref = baseIso && baseIso.length >= 7 ? baseIso : getTodayLocalIso();
  return `${ref.slice(0, 7)}-16`;
}

function getPreset1stNextMonth(baseIso: string): string {
  const ref = baseIso && baseIso.length >= 7 ? baseIso : getTodayLocalIso();
  const [yStr, mStr] = ref.slice(0, 7).split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m) return getTodayLocalIso();
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  return `${nextY}-${String(nextM).padStart(2, '0')}-01`;
}

function describePaySchedule(job: SideJobRecord): string {
  if (job.payFrequency === 'biweekly') {
    return `Quincenal (${job.payDay2 ?? 16} y ${job.payDay1 ?? 1}.º)`;
  }
  if (job.payFrequency === 'weekly') {
    const wd = job.payWeekday ?? 5;
    return `Semanal (${es.salary.sideJobWeekdays[wd] ?? 'Viernes'})`;
  }
  if (job.payFrequency === 'monthly') {
    const day = job.payDay1 ?? 1;
    return `Mensual (día ${day}${job.payInArrears ? ', mes vencido' : ''})`;
  }
  return es.salary.sideJobPayFrequencies.per_entry;
}

export function SideJobsSection({
  year,
  month,
  accent,
  currency,
  currencyFormat,
  payPeriod = 'biweekly',
  sideJobs,
  sideJobEntries,
  onCreateSideJob,
  onUpdateSideJob,
  onAddSideJobEntry,
  onUpdateSideJobEntry,
  onToggleSideJobCollected,
  onDeleteSideJobEntry,
}: SideJobsSectionProps) {
  const fmt = (v: number, cur = currency) => formatCurrency(v, cur, currencyFormat);
  const viewingKey = getMonthKey(year, month);

  const activeJobs = useMemo(() => sideJobs.filter((j) => j.isActive), [sideJobs]);
  const jobById = useMemo(() => new Map(sideJobs.map((j) => [j.id, j])), [sideJobs]);

  // Filter tabs
  const [filter, setFilter] = useState<EntryFilter>('month');

  // Create Entry Form state
  const [selectedJobId, setSelectedJobId] = useState<string>(() => activeJobs[0]?.id ?? '');
  const [sjDesc, setSjDesc] = useState('');
  const [sjRateType, setSjRateType] = useState<'fixed' | 'hourly'>('fixed');
  const [sjHours, setSjHours] = useState('1');
  const [sjRateOrAmount, setSjRateOrAmount] = useState('');
  const [sjCurrency, setSjCurrency] = useState<'ARS' | 'USD'>(
    currency === 'USD' ? 'USD' : 'ARS',
  );
  const [sjEntryDate, setSjEntryDate] = useState<string>(() =>
    getDefaultEntryDate(year, month),
  );
  const [sjExpectedPayDate, setSjExpectedPayDate] = useState<string>(() =>
    computeExpectedPayDate(getDefaultEntryDate(year, month), activeJobs[0]),
  );

  // Keep selectedJobId valid when sideJobs list loads/changes
  useEffect(() => {
    if (selectedJobId && activeJobs.some((j) => j.id === selectedJobId)) return;
    const nextJob = activeJobs[0];
    setSelectedJobId(nextJob?.id ?? '');
    if (nextJob) {
      setSjExpectedPayDate(computeExpectedPayDate(sjEntryDate, nextJob));
    }
  }, [activeJobs, selectedJobId, sjEntryDate]);

  // Reset default dates when navigated month changes
  useEffect(() => {
    const nextEntryDate = getDefaultEntryDate(year, month);
    const currentJob = selectedJobId ? jobById.get(selectedJobId) : activeJobs[0];
    setSjEntryDate(nextEntryDate);
    setSjExpectedPayDate(computeExpectedPayDate(nextEntryDate, currentJob));
  }, [year, month]); // eslint-disable-line react-hooks/exhaustive-deps

  // Inline Edit Entry state
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editJobId, setEditJobId] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editRateType, setEditRateType] = useState<'fixed' | 'hourly'>('fixed');
  const [editHours, setEditHours] = useState('1');
  const [editRateOrAmount, setEditRateOrAmount] = useState('');
  const [editCurrency, setEditCurrency] = useState<'ARS' | 'USD'>('ARS');
  const [editEntryDate, setEditEntryDate] = useState('');
  const [editExpectedPayDate, setEditExpectedPayDate] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editCollected, setEditCollected] = useState(false);

  // Jobs Manager Modal state
  const [showJobsModal, setShowJobsModal] = useState(false);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [jobName, setJobName] = useState('');
  const [jobClient, setJobClient] = useState('');
  const [jobRateType, setJobRateType] = useState<'fixed' | 'hourly'>('fixed');
  const [jobDefaultRate, setJobDefaultRate] = useState('');
  const [jobCurrency, setJobCurrency] = useState<'ARS' | 'USD'>(
    currency === 'USD' ? 'USD' : 'ARS',
  );
  const [jobPayFreq, setJobPayFreq] = useState<SideJobPayFrequency>('per_entry');
  const [jobPayDay1, setJobPayDay1] = useState('1');
  const [jobPayDay2, setJobPayDay2] = useState('16');
  const [jobPayWeekday, setJobPayWeekday] = useState('5');
  const [jobPayInArrears, setJobPayInArrears] = useState(true);

  const monthSummary = useMemo(
    () => summarizeSideJobsForWorkMonth(sideJobEntries, viewingKey, currency, payPeriod),
    [sideJobEntries, viewingKey, currency, payPeriod],
  );

  const counts = useMemo(() => {
    let inMonth = 0;
    let pending = 0;
    for (const e of sideJobEntries) {
      if (isSideJobEntryInWorkMonth(e, viewingKey)) inMonth++;
      if (!e.collected) pending++;
    }
    return { month: inMonth, pending, all: sideJobEntries.length };
  }, [sideJobEntries, viewingKey]);

  const visibleEntries = useMemo(() => {
    const filtered = sideJobEntries.filter((e) => {
      if (filter === 'month') return isSideJobEntryInWorkMonth(e, viewingKey);
      if (filter === 'pending') return !e.collected;
      return true;
    });
    return [...filtered].sort((a, b) => {
      const workCmp = getEffectiveSideJobWorkDate(b).localeCompare(
        getEffectiveSideJobWorkDate(a),
      );
      if (workCmp !== 0) return workCmp;
      return getEffectiveSideJobPayDate(b).localeCompare(getEffectiveSideJobPayDate(a));
    });
  }, [sideJobEntries, filter, viewingKey]);

  const handleSelectCreateJob = (nextJobId: string) => {
    setSelectedJobId(nextJobId);
    const job = jobById.get(nextJobId);
    if (job) {
      setSjRateType(job.rateType);
      setSjCurrency(job.currency);
      if (job.defaultRate > 0) {
        setSjRateOrAmount(String(job.defaultRate));
      }
      setSjExpectedPayDate(computeExpectedPayDate(sjEntryDate, job));
    }
  };

  const handleChangeCreateEntryDate = (nextDate: string) => {
    setSjEntryDate(nextDate);
    const job = selectedJobId ? jobById.get(selectedJobId) : undefined;
    setSjExpectedPayDate(computeExpectedPayDate(nextDate, job));
  };

  const handleAddSideJobSubmit = (e: FormEvent) => {
    e.preventDefault();
    const rateOrAmt = Number(sjRateOrAmount);
    const hrs = sjRateType === 'hourly' ? Number(sjHours) || 0 : 0;
    if (!sjDesc.trim() || !Number.isFinite(rateOrAmt) || rateOrAmt <= 0) return;
    if (sjRateType === 'hourly' && hrs <= 0) return;
    const totalAmt = sjRateType === 'hourly' ? hrs * rateOrAmt : rateOrAmt;
    const entryDate = sjEntryDate || getDefaultEntryDate(year, month);
    const parentJob = selectedJobId ? jobById.get(selectedJobId) : undefined;
    const expectedPayDate =
      sjExpectedPayDate || computeExpectedPayDate(entryDate, parentJob);

    onAddSideJobEntry({
      sideJobId: selectedJobId || undefined,
      description: sjDesc.trim(),
      rateType: sjRateType,
      hours: hrs,
      hourlyRate: sjRateType === 'hourly' ? rateOrAmt : 0,
      amount: totalAmt,
      currency: sjCurrency,
      collected: false,
      collectedAt: null,
      entryDate,
      expectedPayDate,
      notes: '',
    });

    setSjDesc('');
    setSjRateOrAmount(parentJob && parentJob.defaultRate > 0 ? String(parentJob.defaultRate) : '');
    setSjHours('1');
  };

  const startEditingEntry = (entry: SideJobEntryRecord) => {
    setEditingEntryId(entry.id);
    setEditJobId(entry.sideJobId);
    setEditDesc(entry.description);
    setEditRateType(entry.rateType);
    setEditHours(String(entry.hours > 0 ? entry.hours : 1));
    setEditRateOrAmount(
      String(entry.rateType === 'hourly' ? entry.hourlyRate : entry.amount),
    );
    setEditCurrency(entry.currency);
    setEditEntryDate(entry.entryDate);
    setEditExpectedPayDate(getEffectiveSideJobPayDate(entry));
    setEditNotes(entry.notes);
    setEditCollected(entry.collected);
  };

  const handleSaveEntryEdit = (original: SideJobEntryRecord, e: FormEvent) => {
    e.preventDefault();
    const rateOrAmt = Number(editRateOrAmount);
    const hrs = editRateType === 'hourly' ? Number(editHours) || 0 : 0;
    if (!editDesc.trim() || !Number.isFinite(rateOrAmt) || rateOrAmt <= 0) return;
    if (editRateType === 'hourly' && hrs <= 0) return;
    const totalAmt = editRateType === 'hourly' ? hrs * rateOrAmt : rateOrAmt;
    const nextEntryDate = editEntryDate || original.entryDate;
    const nextExpectedPayDate =
      editExpectedPayDate ||
      computeExpectedPayDate(nextEntryDate, jobById.get(editJobId));

    const nextCollectedAt = editCollected
      ? original.collectedAt || new Date().toISOString()
      : null;

    onUpdateSideJobEntry({
      ...original,
      sideJobId: editJobId || original.sideJobId,
      description: editDesc.trim(),
      rateType: editRateType,
      hours: hrs,
      hourlyRate: editRateType === 'hourly' ? rateOrAmt : 0,
      amount: totalAmt,
      currency: editCurrency,
      entryDate: nextEntryDate,
      expectedPayDate: nextExpectedPayDate,
      notes: editNotes.trim(),
      collected: editCollected,
      collectedAt: nextCollectedAt,
    });
    setEditingEntryId(null);
  };

  const resetJobForm = () => {
    setEditingJobId(null);
    setJobName('');
    setJobClient('');
    setJobRateType('fixed');
    setJobDefaultRate('');
    setJobCurrency(currency === 'USD' ? 'USD' : 'ARS');
    setJobPayFreq('per_entry');
    setJobPayDay1('1');
    setJobPayDay2('16');
    setJobPayWeekday('5');
    setJobPayInArrears(true);
  };

  const startEditingJob = (job: SideJobRecord) => {
    setEditingJobId(job.id);
    setJobName(job.name);
    setJobClient(job.client);
    setJobRateType(job.rateType);
    setJobDefaultRate(job.defaultRate > 0 ? String(job.defaultRate) : '');
    setJobCurrency(job.currency);
    setJobPayFreq(job.payFrequency);
    setJobPayDay1(String(job.payDay1 ?? 1));
    setJobPayDay2(String(job.payDay2 ?? 16));
    setJobPayWeekday(String(job.payWeekday ?? 5));
    setJobPayInArrears(job.payInArrears);
  };

  const handleSaveJob = (e: FormEvent) => {
    e.preventDefault();
    if (!jobName.trim()) return;
    const rateNum = Number(jobDefaultRate) || 0;
    const clampedDay1 = Math.min(31, Math.max(1, Number(jobPayDay1) || 1));
    const clampedDay2 = Math.min(31, Math.max(1, Number(jobPayDay2) || 16));
    const clampedWeekday = Math.min(6, Math.max(0, Number(jobPayWeekday) || 0));

    const payload: Omit<SideJobRecord, 'id'> = {
      name: jobName.trim(),
      client: jobClient.trim(),
      rateType: jobRateType,
      defaultRate: Math.max(0, rateNum),
      currency: jobCurrency,
      payFrequency: jobPayFreq,
      payDay1: jobPayFreq === 'biweekly' || jobPayFreq === 'monthly' ? clampedDay1 : null,
      payDay2: jobPayFreq === 'biweekly' ? clampedDay2 : null,
      payWeekday: jobPayFreq === 'weekly' ? clampedWeekday : null,
      payInArrears: jobPayFreq === 'monthly' ? jobPayInArrears : true,
      isActive: editingJobId ? (jobById.get(editingJobId)?.isActive ?? true) : true,
    };

    if (editingJobId) {
      onUpdateSideJob({ id: editingJobId, ...payload });
    } else {
      onCreateSideJob(payload);
    }
    resetJobForm();
  };

  const createEffPayDate = sjExpectedPayDate || sjEntryDate;
  const createWavePreview = getSideJobWave(createEffPayDate);
  const createWaveLabel = formatWaveBadgeLabel(sjEntryDate, createEffPayDate);
  const createPeriodIndex = getSideJobSalaryPeriodIndex(
    { entryDate: sjEntryDate, expectedPayDate: sjExpectedPayDate || null },
    payPeriod,
  );
  const createPeriodLabel = formatSalaryPeriodBadge(createPeriodIndex, payPeriod);
  const q1WorkTotal = monthSummary.byPeriod[1]?.profileCurrency.total ?? 0;
  const q2WorkTotal = monthSummary.byPeriod[2]?.profileCurrency.total ?? 0;

  const hasPeriodSplit = payPeriod === 'biweekly' && (q1WorkTotal > 0 || q2WorkTotal > 0);
  const inputControlClass =
    'h-8 rounded-lg border border-white/10 bg-[#0F1218] px-2 text-[11px] text-white placeholder:text-[#64748B] [color-scheme:dark] transition focus:border-white/30 focus:outline-none';
  const editControlClass =
    'h-8 rounded-lg border border-white/10 bg-[#171B24] px-2 text-[11px] text-white placeholder:text-[#64748B] [color-scheme:dark] transition focus:border-white/30 focus:outline-none';
  const modalControlClass =
    'h-9 w-full rounded-lg border border-white/10 bg-[#171B24] px-2.5 text-xs text-white placeholder:text-[#64748B] [color-scheme:dark] transition focus:border-white/30 focus:outline-none';
  const presetBtnClass =
    'rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-[#CBD5E1] transition hover:border-white/25 hover:bg-white/10 hover:text-white';

  return (
    <section
      aria-label={es.salary.sideJobsTitle}
      className="rounded-xl border border-white/10 bg-[#171B24] p-3.5 space-y-3"
    >
      {/* Header */}
      <div className="flex items-start sm:items-center justify-between gap-2">
        <h2 className="text-xs font-semibold leading-snug text-white">
          {es.salary.sideJobsTitle}
        </h2>
        <button
          type="button"
          onClick={() => setShowJobsModal(true)}
          className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] transition hover:border-white/25 hover:bg-white/10 hover:text-white"
        >
          <Briefcase className="h-3 w-3" />
          {es.salary.manageSideJobs}
        </button>
      </div>

      {/* Subtotals for selected month */}
      {(monthSummary.profileCurrency.total > 0 || monthSummary.foreignCurrencies.length > 0) && (
        <div className="rounded-lg border border-white/10 bg-[#0F1218] px-3 py-2 space-y-1.5">
          {monthSummary.profileCurrency.total > 0 && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] tabular-nums">
              <span className="font-medium text-emerald-300">
                {es.salary.sideJobCollectedLabel}: {fmt(monthSummary.profileCurrency.collected)}
                {monthSummary.profileCurrency.collectedWave1 > 0 &&
                  monthSummary.profileCurrency.collectedWave2 > 0 && (
                    <span className="ml-1 text-[10px] font-normal text-[#94A3B8]">
                      (O1: {fmt(monthSummary.profileCurrency.collectedWave1)} · O2:{' '}
                      {fmt(monthSummary.profileCurrency.collectedWave2)})
                    </span>
                  )}
              </span>
              {monthSummary.profileCurrency.pending > 0 && (
                <>
                  <span className="text-[#475569]">·</span>
                  <span className="font-medium text-amber-300">
                    {es.salary.sideJobPendingLabel}: {fmt(monthSummary.profileCurrency.pending)}
                  </span>
                </>
              )}
            </div>
          )}

          {(hasPeriodSplit || monthSummary.foreignCurrencies.length > 0) && (
            <div
              className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] tabular-nums ${
                monthSummary.profileCurrency.total > 0 ? 'border-t border-white/5 pt-1.5' : ''
              }`}
            >
              {hasPeriodSplit && (
                <span className="text-[#94A3B8]">
                  {q1WorkTotal > 0 && `1ª Q: ${fmt(q1WorkTotal)}`}
                  {q1WorkTotal > 0 && q2WorkTotal > 0 && ' · '}
                  {q2WorkTotal > 0 && `2ª Q: ${fmt(q2WorkTotal)}`}
                </span>
              )}
              {monthSummary.foreignCurrencies.map((fx) => (
                <span
                  key={fx.currency}
                  className="rounded-md border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-200"
                >
                  {fx.currency}: {fx.collected > 0 ? `Cob. ${fmt(fx.collected, fx.currency)}` : ''}
                  {fx.collected > 0 && fx.pending > 0 ? ' · ' : ''}
                  {fx.pending > 0 ? `Pend. ${fmt(fx.pending, fx.currency)}` : ''}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create entry form */}
      <form
        onSubmit={handleAddSideJobSubmit}
        className="rounded-lg border border-white/10 bg-[#0F1218]/60 p-2.5 space-y-2"
      >
        {/* Row 1: Job + Description */}
        <div
          className={
            activeJobs.length > 0
              ? 'grid grid-cols-1 gap-1.5 sm:grid-cols-[minmax(0,145px)_minmax(0,1fr)]'
              : 'grid grid-cols-1'
          }
        >
          {activeJobs.length > 0 && (
            <select
              aria-label={es.salary.sideJobName}
              value={selectedJobId}
              onChange={(e) => handleSelectCreateJob(e.target.value)}
              className={`w-full min-w-0 ${inputControlClass}`}
            >
              {activeJobs.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.name}
                </option>
              ))}
            </select>
          )}
          <input
            value={sjDesc}
            onChange={(e) => setSjDesc(e.target.value)}
            placeholder="Descripción / trabajo..."
            className={`w-full min-w-0 ${inputControlClass}`}
          />
        </div>

        {/* Row 2: Pricing controls + Submit button (never wraps + to an orphan row) */}
        <div
          className={
            sjRateType === 'hourly'
              ? 'grid grid-cols-[60px_50px_64px_minmax(0,1fr)_36px] gap-1.5 items-center'
              : 'grid grid-cols-[72px_70px_minmax(0,1fr)_36px] gap-1.5 items-center'
          }
        >
          <select
            aria-label="Tipo de tarifa"
            value={sjRateType}
            onChange={(e) => setSjRateType(e.target.value as 'fixed' | 'hourly')}
            className={`w-full min-w-0 px-1.5 ${inputControlClass}`}
          >
            <option value="fixed">Fijo</option>
            <option value="hourly">Hs</option>
          </select>
          {sjRateType === 'hourly' && (
            <input
              type="number"
              step="0.5"
              min={0}
              value={sjHours}
              onChange={(e) => setSjHours(e.target.value)}
              placeholder="Hs"
              className={`w-full min-w-0 px-1.5 text-center ${inputControlClass}`}
            />
          )}
          <select
            aria-label={es.salary.sideJobCurrencyLabel}
            value={sjCurrency}
            onChange={(e) => setSjCurrency(e.target.value as 'ARS' | 'USD')}
            className={`w-full min-w-0 px-1.5 ${inputControlClass}`}
          >
            <option value="ARS">ARS</option>
            <option value="USD">USD</option>
          </select>
          <input
            type="number"
            step="0.01"
            min={0}
            value={sjRateOrAmount}
            onChange={(e) => setSjRateOrAmount(e.target.value)}
            placeholder={sjRateType === 'hourly' ? '$/h' : 'Monto'}
            className={`w-full min-w-0 ${inputControlClass}`}
          />
          <button
            type="submit"
            title={es.salary.addSideJobEntry}
            aria-label={es.salary.addSideJobEntry}
            className="flex h-8 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-semibold text-white transition hover:brightness-110"
            style={{ backgroundColor: accent.hex }}
          >
            +
          </button>
        </div>

        {/* Row 3: Dates grid */}
        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <label className="min-w-0 space-y-1">
            <span className="block text-[10px] font-medium text-[#94A3B8]">
              {es.salary.sideJobEntryDateLabel}
            </span>
            <input
              type="date"
              value={sjEntryDate}
              onChange={(e) => handleChangeCreateEntryDate(e.target.value)}
              className={`w-full min-w-0 [color-scheme:dark] ${inputControlClass}`}
            />
          </label>
          <label className="min-w-0 space-y-1">
            <span className="block text-[10px] font-medium text-[#94A3B8]">
              {es.salary.sideJobExpectedPayDateLabel}
            </span>
            <input
              type="date"
              value={sjExpectedPayDate}
              onChange={(e) => setSjExpectedPayDate(e.target.value)}
              className={`w-full min-w-0 [color-scheme:dark] ${inputControlClass}`}
            />
          </label>
        </div>

        {/* Row 4: Payday presets + computed wave/period preview badges */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setSjExpectedPayDate(getTodayLocalIso())}
              className={presetBtnClass}
            >
              {es.salary.sideJobPresetToday}
            </button>
            <button
              type="button"
              onClick={() => setSjExpectedPayDate(getPreset1stThisMonth(sjEntryDate))}
              className={presetBtnClass}
            >
              {es.salary.sideJobPreset1stThis}
            </button>
            <button
              type="button"
              onClick={() => setSjExpectedPayDate(getPreset16th(sjEntryDate))}
              className={presetBtnClass}
            >
              {es.salary.sideJobPreset16th}
            </button>
            <button
              type="button"
              onClick={() => setSjExpectedPayDate(getPreset1stNextMonth(sjEntryDate))}
              className={presetBtnClass}
            >
              {es.salary.sideJobPreset1stNext}
            </button>
          </div>

          <div className="flex items-center gap-1">
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                createWavePreview === 1
                  ? 'bg-sky-500/15 text-sky-300'
                  : 'bg-emerald-500/15 text-emerald-300'
              }`}
            >
              {createWaveLabel}
            </span>
            <span className="rounded-md bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-medium text-violet-300">
              {createPeriodLabel}
            </span>
          </div>
        </div>
      </form>

      {/* Filter pills */}
      {sideJobEntries.length > 0 && (
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-white/5 bg-[#0F1218] p-1">
          {(
            [
              { id: 'month', label: es.salary.sideJobFilterMonth, count: counts.month },
              { id: 'pending', label: es.salary.sideJobFilterPending, count: counts.pending },
              { id: 'all', label: es.salary.sideJobFilterAll, count: counts.all },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-md px-2.5 py-1 text-[10px] font-medium transition ${
                  active
                    ? 'bg-white/15 text-white shadow-sm'
                    : 'text-[#94A3B8] hover:bg-white/5 hover:text-white'
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            );
          })}
        </div>
      )}

      {/* Entries list */}
      {visibleEntries.length === 0 ? (
        sideJobEntries.length > 0 && (
          <p className="text-[11px] text-[#64748B]">{es.salary.sideJobsEmptyHint}</p>
        )
      ) : (
        <div className="max-h-80 overflow-y-auto space-y-2 pr-0.5 text-[11px]">
          {visibleEntries.map((entry) => {
            const parentJob = jobById.get(entry.sideJobId);
            const effPayDate = getEffectiveSideJobPayDate(entry);
            const wave = getSideJobWave(entry);
            const waveLabel = formatWaveBadgeLabel(entry.entryDate, effPayDate);
            const periodIndex = getSideJobSalaryPeriodIndex(entry, payPeriod);
            const periodBadgeLabel = formatSalaryPeriodBadge(periodIndex, payPeriod);
            const isEditing = editingEntryId === entry.id;

            if (isEditing) {
              const selectableJobs = sideJobs.filter(
                (j) => j.isActive || j.id === editJobId,
              );
              return (
                <form
                  key={entry.id}
                  onSubmit={(e) => handleSaveEntryEdit(entry, e)}
                  className="rounded-xl border border-white/20 bg-[#0F1218] p-3 space-y-2.5"
                >
                  <div
                    className={
                      selectableJobs.length > 0
                        ? 'grid grid-cols-1 gap-1.5 sm:grid-cols-[minmax(0,145px)_minmax(0,1fr)]'
                        : 'grid grid-cols-1'
                    }
                  >
                    {selectableJobs.length > 0 && (
                      <select
                        value={editJobId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setEditJobId(nextId);
                          const j = jobById.get(nextId);
                          if (j) {
                            setEditExpectedPayDate(computeExpectedPayDate(editEntryDate, j));
                          }
                        }}
                        className={`w-full min-w-0 ${editControlClass}`}
                      >
                        {selectableJobs.map((j) => (
                          <option key={j.id} value={j.id}>
                            {j.name}
                            {!j.isActive ? ` (${es.salary.sideJobArchivedBadge})` : ''}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      placeholder="Descripción"
                      className={`w-full min-w-0 ${editControlClass}`}
                    />
                  </div>

                  <div
                    className={
                      editRateType === 'hourly'
                        ? 'grid grid-cols-[62px_54px_66px_minmax(0,1fr)] gap-1.5 items-center'
                        : 'grid grid-cols-[76px_74px_minmax(0,1fr)] gap-1.5 items-center'
                    }
                  >
                    <select
                      value={editRateType}
                      onChange={(e) => setEditRateType(e.target.value as 'fixed' | 'hourly')}
                      className={`w-full min-w-0 px-1.5 ${editControlClass}`}
                    >
                      <option value="fixed">Fijo</option>
                      <option value="hourly">Hs</option>
                    </select>
                    {editRateType === 'hourly' && (
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        value={editHours}
                        onChange={(e) => setEditHours(e.target.value)}
                        className={`w-full min-w-0 px-1.5 text-center ${editControlClass}`}
                      />
                    )}
                    <select
                      value={editCurrency}
                      onChange={(e) => setEditCurrency(e.target.value as 'ARS' | 'USD')}
                      className={`w-full min-w-0 px-1.5 ${editControlClass}`}
                    >
                      <option value="ARS">ARS</option>
                      <option value="USD">USD</option>
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={editRateOrAmount}
                      onChange={(e) => setEditRateOrAmount(e.target.value)}
                      className={`w-full min-w-0 ${editControlClass}`}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="min-w-0 space-y-1">
                      <span className="block text-[10px] font-medium text-[#94A3B8]">
                        {es.salary.sideJobEntryDateLabel}
                      </span>
                      <input
                        type="date"
                        value={editEntryDate}
                        onChange={(e) => {
                          setEditEntryDate(e.target.value);
                          setEditExpectedPayDate(
                            computeExpectedPayDate(e.target.value, jobById.get(editJobId)),
                          );
                        }}
                        className={`w-full min-w-0 [color-scheme:dark] ${editControlClass}`}
                      />
                    </label>
                    <label className="min-w-0 space-y-1">
                      <span className="block text-[10px] font-medium text-[#94A3B8]">
                        {es.salary.sideJobExpectedPayDateLabel}
                      </span>
                      <input
                        type="date"
                        value={editExpectedPayDate}
                        onChange={(e) => setEditExpectedPayDate(e.target.value)}
                        className={`w-full min-w-0 [color-scheme:dark] ${editControlClass}`}
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setEditExpectedPayDate(getTodayLocalIso())}
                      className={presetBtnClass}
                    >
                      {es.salary.sideJobPresetToday}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditExpectedPayDate(getPreset1stThisMonth(editEntryDate))}
                      className={presetBtnClass}
                    >
                      {es.salary.sideJobPreset1stThis}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditExpectedPayDate(getPreset16th(editEntryDate))}
                      className={presetBtnClass}
                    >
                      {es.salary.sideJobPreset16th}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditExpectedPayDate(getPreset1stNextMonth(editEntryDate))}
                      className={presetBtnClass}
                    >
                      {es.salary.sideJobPreset1stNext}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2">
                    <label className="inline-flex items-center gap-2 text-[11px] text-[#CBD5E1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editCollected}
                        onChange={(e) => setEditCollected(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-white/20 bg-[#171B24] accent-emerald-500 [color-scheme:dark]"
                      />
                      {es.salary.sideJobCollectedLabel}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingEntryId(null)}
                        className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] transition hover:bg-white/5 hover:text-white"
                      >
                        {es.app.cancel}
                      </button>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded-lg px-3 py-1 text-[11px] font-semibold text-white transition hover:brightness-110"
                        style={{ backgroundColor: accent.hex }}
                      >
                        <Check className="h-3 w-3" />
                        {es.app.save}
                      </button>
                    </div>
                  </div>
                </form>
              );
            }

            return (
              <div
                key={entry.id}
                className="rounded-lg border border-white/10 bg-[#0F1218] px-3 py-2.5 space-y-2 transition hover:border-white/15"
              >
                {/* Row 1: Title + Job/Hours badges on left, Amount on right */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium text-white break-words">
                      {entry.description}
                    </span>
                    {parentJob && parentJob.name !== DEFAULT_SIDE_JOB_NAME && (
                      <span className="shrink-0 rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-medium text-[#CBD5E1]">
                        {parentJob.name}
                      </span>
                    )}
                    {entry.rateType === 'hourly' && entry.hours > 0 && (
                      <span className="shrink-0 rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-[#CBD5E1]">
                        ({entry.hours}h)
                      </span>
                    )}
                  </div>
                  <span
                    className={`shrink-0 font-mono text-xs font-semibold tabular-nums ${
                      entry.collected ? 'text-emerald-300' : 'text-white'
                    }`}
                  >
                    {fmt(entry.amount, entry.currency)}
                  </span>
                </div>

                {/* Row 2: Dates + Wave/Period badges on left, Actions on right */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[#94A3B8]">
                    <span className="tabular-nums">{formatShortDate(entry.entryDate)}</span>
                    <span className="text-[#475569]">·</span>
                    <span className="tabular-nums">Cobro: {formatShortDate(effPayDate)}</span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                        wave === 1
                          ? 'bg-sky-500/15 text-sky-300'
                          : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {waveLabel}
                    </span>
                    <span className="rounded-md bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-medium text-violet-300">
                      {periodBadgeLabel}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEditingEntry(entry)}
                      title={es.app.edit}
                      className="rounded-md p-1 text-[#94A3B8] transition hover:bg-white/10 hover:text-white"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleSideJobCollected(entry.id)}
                      className={`rounded-md border px-2.5 py-0.5 text-[10px] font-medium transition ${
                        entry.collected
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/20'
                          : 'border-white/15 bg-white/5 text-white hover:border-white/25 hover:bg-white/10'
                      }`}
                    >
                      {entry.collected ? 'Cobrado ✓' : 'Cobrar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSideJobEntry(entry.id)}
                      title={es.app.delete}
                      className="rounded-md p-1 text-rose-400/75 transition hover:bg-rose-500/10 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Jobs Management Modal */}
      {showJobsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setShowJobsModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#171B24] p-5 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <h3 className="text-base font-semibold text-white">
                  {es.salary.sideJobsManagerTitle}
                </h3>
                <p className="mt-0.5 text-xs text-[#94A3B8]">
                  Configurá clientes, tarifas y fechas de cobro automáticas (Ola 1 / Ola 2).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowJobsModal(false)}
                className="shrink-0 rounded-lg p-1.5 text-[#94A3B8] transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Create / Edit Job Form */}
            <form
              onSubmit={handleSaveJob}
              className="rounded-xl border border-white/10 bg-[#0F1218] p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">
                  {editingJobId ? 'Editar trabajo aparte' : es.salary.addSideJob}
                </span>
                {editingJobId && (
                  <button
                    type="button"
                    onClick={resetJobForm}
                    className="text-[11px] text-[#94A3B8] hover:text-white"
                  >
                    {es.app.cancel}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">
                    Nombre
                  </label>
                  <input
                    required
                    value={jobName}
                    onChange={(e) => setJobName(e.target.value)}
                    placeholder="Ej. Clases, QA Freelance"
                    className={modalControlClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">
                    {es.salary.sideJobClientLabel}
                  </label>
                  <input
                    value={jobClient}
                    onChange={(e) => setJobClient(e.target.value)}
                    placeholder="Ej. Estudio X"
                    className={modalControlClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <div className="col-span-2 sm:col-span-1">
                  <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">Tipo</label>
                  <select
                    value={jobRateType}
                    onChange={(e) => setJobRateType(e.target.value as 'fixed' | 'hourly')}
                    className={modalControlClass}
                  >
                    <option value="fixed">{es.salary.sideJobTypeFixed}</option>
                    <option value="hourly">{es.salary.sideJobTypeHourly}</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">
                    {es.salary.sideJobDefaultRateLabel}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={jobDefaultRate}
                    onChange={(e) => setJobDefaultRate(e.target.value)}
                    placeholder="0"
                    className={modalControlClass}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">
                    {es.salary.sideJobCurrencyLabel}
                  </label>
                  <select
                    value={jobCurrency}
                    onChange={(e) => setJobCurrency(e.target.value as 'ARS' | 'USD')}
                    className={modalControlClass}
                  >
                    <option value="ARS">ARS</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">
                    {es.salary.sideJobPayFrequencyLabel}
                  </label>
                  <select
                    value={jobPayFreq}
                    onChange={(e) => setJobPayFreq(e.target.value as SideJobPayFrequency)}
                    className={modalControlClass}
                  >
                    <option value="per_entry">{es.salary.sideJobPayFrequencies.per_entry}</option>
                    <option value="weekly">{es.salary.sideJobPayFrequencies.weekly}</option>
                    <option value="biweekly">{es.salary.sideJobPayFrequencies.biweekly}</option>
                    <option value="monthly">{es.salary.sideJobPayFrequencies.monthly}</option>
                  </select>
                </div>

                {jobPayFreq === 'biweekly' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">
                        {es.salary.sideJobPayDay1Label}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={jobPayDay1}
                        onChange={(e) => setJobPayDay1(e.target.value)}
                        className={modalControlClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">
                        {es.salary.sideJobPayDay2Label}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={jobPayDay2}
                        onChange={(e) => setJobPayDay2(e.target.value)}
                        className={modalControlClass}
                      />
                    </div>
                  </div>
                )}

                {jobPayFreq === 'weekly' && (
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">
                      {es.salary.sideJobPayWeekdayLabel}
                    </label>
                    <select
                      value={jobPayWeekday}
                      onChange={(e) => setJobPayWeekday(e.target.value)}
                      className={modalControlClass}
                    >
                      {es.salary.sideJobWeekdays.map((label, idx) => (
                        <option key={label} value={idx}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {jobPayFreq === 'monthly' && (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:items-end">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">
                        {es.salary.sideJobMonthlyPayDayLabel}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={jobPayDay1}
                        onChange={(e) => setJobPayDay1(e.target.value)}
                        className={modalControlClass}
                      />
                    </div>
                    <label className="flex items-center gap-2 pb-2 text-[11px] text-[#CBD5E1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={jobPayInArrears}
                        onChange={(e) => setJobPayInArrears(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-white/20 bg-[#171B24] accent-emerald-500 [color-scheme:dark]"
                      />
                      {es.salary.sideJobPayInArrearsLabel}
                    </label>
                  </div>
                )}
              </div>

              <button
                type="submit"
                className="h-9 w-full rounded-lg text-xs font-semibold text-white transition hover:brightness-110"
                style={{ backgroundColor: accent.hex }}
              >
                {editingJobId ? es.app.save : es.salary.addSideJob}
              </button>
            </form>

            {/* Existing Jobs list */}
            <div className="space-y-2">
              {sideJobs.length > 0 && (
                <p className="text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
                  Trabajos configurados ({sideJobs.length})
                </p>
              )}
              {sideJobs.length === 0 ? (
                <p className="text-xs text-[#94A3B8]">
                  Si no creás trabajos específicos, las entradas se guardan bajo &ldquo;{DEFAULT_SIDE_JOB_NAME}&rdquo;.
                </p>
              ) : (
                [...sideJobs]
                  .sort((a, b) => Number(b.isActive) - Number(a.isActive))
                  .map((job) => (
                    <div
                      key={job.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                        job.isActive
                          ? 'border-white/10 bg-[#0F1218]'
                          : 'border-white/5 bg-[#0F1218]/50 opacity-60'
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-medium text-white">{job.name}</span>
                          {job.client && (
                            <span className="truncate text-[11px] text-[#94A3B8]">
                              · {job.client}
                            </span>
                          )}
                          {!job.isActive && (
                            <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] text-[#94A3B8]">
                              {es.salary.sideJobArchivedBadge}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#94A3B8]">
                          {describePaySchedule(job)}
                          {job.defaultRate > 0
                            ? ` · ${fmt(job.defaultRate, job.currency)}${job.rateType === 'hourly' ? '/h' : ''}`
                            : ` · ${job.currency}`}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditingJob(job)}
                          title={es.app.edit}
                          className="rounded-lg p-1.5 text-[#94A3B8] transition hover:bg-white/10 hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSideJob({ ...job, isActive: !job.isActive })
                          }
                          title={job.isActive ? es.salary.sideJobArchive : es.salary.sideJobRestore}
                          className="rounded-lg p-1.5 text-[#94A3B8] transition hover:bg-white/10 hover:text-white"
                        >
                          {job.isActive ? (
                            <Archive className="h-3.5 w-3.5" />
                          ) : (
                            <RotateCcw className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
