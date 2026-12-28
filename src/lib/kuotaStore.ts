import type { CardNetwork } from '../components/CardsView';
import { getWorkingDaysInMonth, type ClosingRuleType, type PayPeriodType } from './calculations';
import { supabase } from './supabase';

export interface PaymentSpaceRecord {
  id: string;
  name: string;
  spaceType: 'personal' | 'family' | 'custom';
  ownerId: string;
  householdId: string | null;
}

export interface CardRecord {
  id: string;
  userId?: string;
  name: string;
  dueDay: number;
  closingDay: number | null;
  closingRuleType: ClosingRuleType;
  closingOrdinal: number | null;
  closingWeekday: number | null;
  dueOffsetDays: number | null;
  colorHex: string;
  network: CardNetwork;
  spaceId: string | null;
}

export interface PaymentDateConfig {
  id: string;
  userId?: string;
  isOwn?: boolean;
  dayOfMonth: number;
  label: string;
  cardIds: string[];
}

export type ExpenseKind = 'single' | 'installments' | 'fixed';
export type IndexType = 'none' | 'ipc' | 'icl';

export interface ExpensePlanRecord {
  id: string;
  paymentMethodId: string | null;
  spaceId: string | null;
  paymentDateId?: string | null;
  description: string;
  category: string;
  purchaseDate: string | null;
  kind: ExpenseKind;
  installmentAmount: number;
  totalInstallments: number;
  startYear: number;
  startMonth: number;
  startInstallment: number;
  endedAtKey?: string | null;
  indexType: IndexType;
  indexPeriodMonths: number | null;
}

export interface ExpenseInstallmentRecord {
  id: string;
  planId: string;
  paymentMethodId: string | null;
  year: number;
  month: number;
  installmentNumber: number;
  amount: number;
  isPaid: boolean;
}

export interface FixedExpenseValueRecord {
  id: string;
  planId: string;
  effectiveYear: number;
  effectiveMonth: number;
  amount: number;
  source: 'manual' | 'estimated' | 'indexed';
}

export interface FixedExpenseCardOverrideRecord {
  id: string;
  planId: string;
  year: number;
  month: number;
  paymentMethodId: string | null;
}

export interface IndexRateRecord {
  indexName: 'ipc' | 'icl';
  year: number;
  month: number;
  value: number; // monthly % e.g. 2.8
}

export interface WorkEntryRecord {
  id: string;
  day: number;
  inTime: string;
  outTime: string;
  hours: number;
  notes: string;
}

export interface IncomeItemRecord {
  id: string;
  name: string;
  mode: 'fixed' | 'percent';
  value: number;
  isDefault: boolean;
  quincena: 1 | 2;
  effectiveYear?: number;
  effectiveMonth?: number;
  endedAtKey?: string | null; // YYYY-MM from which this item is deleted/hidden onward
}

export function isIncomeItemActiveInMonth(
  item: IncomeItemRecord,
  year: number,
  month: number,
): boolean {
  const targetKey = getMonthKey(year, month);
  if (item.effectiveYear && item.effectiveMonth) {
    const startKey = getMonthKey(item.effectiveYear, item.effectiveMonth);
    if (targetKey < startKey) return false;
  }
  if (item.endedAtKey && targetKey >= item.endedAtKey) {
    return false;
  }
  return true;
}

export function isFixedPlanActiveInMonth(
  plan: Pick<ExpensePlanRecord, 'kind' | 'startYear' | 'startMonth' | 'endedAtKey'>,
  year: number,
  month: number,
): boolean {
  if (plan.kind !== 'fixed') return false;
  const targetKey = getMonthKey(year, month);
  const startKey = getMonthKey(plan.startYear, plan.startMonth);
  if (targetKey < startKey) return false;
  if (plan.endedAtKey && targetKey >= plan.endedAtKey) {
    return false;
  }
  return true;
}

export type SideJobPayFrequency = 'per_entry' | 'weekly' | 'biweekly' | 'monthly';

export interface SideJobRecord {
  id: string;
  name: string;
  client: string;
  rateType: 'fixed' | 'hourly';
  defaultRate: number;
  payFrequency: SideJobPayFrequency;
  payDay1: number | null;
  payDay2: number | null;
  payWeekday: number | null; // 0 = Sunday .. 6 = Saturday
  payInArrears: boolean;
  currency: 'ARS' | 'USD';
  isActive: boolean;
}

export interface SideJobEntryRecord {
  id: string;
  sideJobId: string;
  description: string;
  rateType: 'fixed' | 'hourly';
  hours: number;
  hourlyRate: number;
  amount: number;
  currency: 'ARS' | 'USD';
  collected: boolean;
  collectedAt: string | null;
  entryDate: string;
  expectedPayDate: string | null;
  notes: string;
}

export interface HouseholdMemberRecord {
  id: string;
  householdId: string;
  spaceId?: string;
  email: string;
  role: 'owner' | 'editor' | 'viewer';
  status?: 'active' | 'pending';
  inviterName?: string;
  inviterEmail?: string;
}

export interface AuditLogRecord {
  id: string;
  action: string;
  entity: string;
  createdAt: string;
}

export interface SalaryPeriodSettlement {
  periodIndex: number; // 1 or 2 for biweekly, 1..5 for weekly, 1 for monthly
  hourlyRate: number;
  extrasAmount: number;
  invoiced: boolean;
  invoicedAmount: number | null;
  invoicedAt: string | null;
  extrasCollected: boolean;
  extrasCollectedAt: string | null;
}

export interface SalaryMonthSnapshot {
  monthKey: string; // YYYY-MM
  payPeriod: PayPeriodType;
  periods: SalaryPeriodSettlement[];
  totalHours: number;
  totalInvoiced: number;
  totalExtrasCollected: number;
  closedAt: string;
}

export interface UserProfileSettings {
  fullName: string;
  currency: string;
  currencyFormat: string;
  defaultHourlyRate: number;
  defaultStartTime: string;
  defaultEndTime: string;
  includeHolidaysInAuto: boolean;
  salaryEnabled: boolean;
  payPeriod: PayPeriodType;
  avatarUrl: string | null;
  carryOverByMonth: Record<string, number>;
}

export interface SharedSalaryBreakdownItem {
  userId: string;
  name: string;
  prevMonthQ2: number;
  currentMonthQ1: number;
  currentMonthQ2: number;
  extras: number;
  extrasWave1: number;
  extrasWave2: number;
}

export interface KuotaState {
  profile: UserProfileSettings;
  sharedSpaceIncome: number;
  sharedPrevMonthQ2Income: number;
  sharedCurrentMonthQ1Income: number;
  sharedCurrentMonthQ2Income: number;
  sharedExtrasIncome: number;
  sharedExtrasWave1Income: number;
  sharedExtrasWave2Income: number;
  sharedSalaryBreakdown: SharedSalaryBreakdownItem[];
  sharedMonthlyIncomeByMonth: Record<string, number>;
  spaces: PaymentSpaceRecord[];
  cards: CardRecord[];
  paymentDates: PaymentDateConfig[];
  plans: ExpensePlanRecord[];
  installments: ExpenseInstallmentRecord[];
  fixedValues: FixedExpenseValueRecord[];
  fixedCardOverrides: FixedExpenseCardOverrideRecord[];
  indexRates: IndexRateRecord[];
  workEntries: WorkEntryRecord[];
  workEntriesByMonth: Record<string, WorkEntryRecord[]>;
  holidaysByMonth: Record<string, number[]>;
  salaryPeriodsByMonth: Record<string, SalaryPeriodSettlement[]>;
  salaryHistory: Record<string, SalaryMonthSnapshot>;
  incomeItems: IncomeItemRecord[];
  sideJobs: SideJobRecord[];
  sideJobEntries: SideJobEntryRecord[];
  householdMembers: HouseholdMemberRecord[];
  auditLogs: AuditLogRecord[];
}

const CARRY_OVER_MONTH_KEY_RE = /^\d{4}-\d{2}$/;

export function sanitizeCarryOverByMonth(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!CARRY_OVER_MONTH_KEY_RE.test(key)) continue;
    let parsed: number;
    if (typeof value === 'number') {
      parsed = value;
    } else if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) continue;
      parsed = Number(trimmed);
    } else {
      continue;
    }
    if (Number.isFinite(parsed)) {
      result[key] = parsed;
    }
  }
  return result;
}

export function setCarryOverForMonth(
  map: Record<string, number>,
  monthKey: string,
  value: number | null,
): Record<string, number> {
  const next = { ...map };
  if (value === null) {
    delete next[monthKey];
    return next;
  }
  if (!CARRY_OVER_MONTH_KEY_RE.test(monthKey) || !Number.isFinite(value)) {
    return next;
  }
  next[monthKey] = value;
  return next;
}

export function getMonthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function getDefaultArgentinaHolidays(month: number): number[] {
  const fixedHolidays: Record<number, number[]> = {
    1: [1],
    3: [24],
    4: [2],
    5: [1, 25],
    6: [20],
    7: [9],
    12: [8, 25],
  };
  return fixedHolidays[month] ?? [];
}

export function createEmptyState(year: number, month: number): KuotaState {
  const currentKey = getMonthKey(year, month);
  const defaultHolidays = getDefaultArgentinaHolidays(month);

  return {
    profile: {
      fullName: '',
      currency: 'ARS',
      currencyFormat: 'es-AR',
      defaultHourlyRate: 7500,
      defaultStartTime: '07:00',
      defaultEndTime: '17:00',
      includeHolidaysInAuto: false,
      salaryEnabled: false,
      payPeriod: 'biweekly',
      avatarUrl: null,
      carryOverByMonth: {},
    },
    sharedSpaceIncome: 0,
    sharedPrevMonthQ2Income: 0,
    sharedCurrentMonthQ1Income: 0,
    sharedCurrentMonthQ2Income: 0,
    sharedExtrasIncome: 0,
    sharedExtrasWave1Income: 0,
    sharedExtrasWave2Income: 0,
    sharedSalaryBreakdown: [],
    sharedMonthlyIncomeByMonth: {},
    spaces: [],
    cards: [],
    paymentDates: [],
    plans: [],
    installments: [],
    fixedValues: [],
    fixedCardOverrides: [],
    indexRates: [],
    workEntries: [],
    workEntriesByMonth: {},
    holidaysByMonth: { [currentKey]: defaultHolidays },
    salaryPeriodsByMonth: {},
    salaryHistory: {},
    incomeItems: [],
    sideJobs: [],
    sideJobEntries: [],
    householdMembers: [],
    auditLogs: [],
  };
}

export function createDemoState(year: number, month: number): KuotaState {
  const base = createEmptyState(year, month);
  const key = getMonthKey(year, month);
  const demoCardId = 'demo-card-visa';
  const demoPlanId = 'demo-plan-internet';
  const demoPlan2Id = 'demo-plan-notebook';
  const demoSpaceId = 'demo-space-casa';
  const demoSharedCardId = 'demo-card-casa';
  const demoSharedPlanId = 'demo-plan-alquiler';

  return {
    ...base,
    profile: {
      ...base.profile,
      fullName: 'Usuario Demo',
      salaryEnabled: true,
      payPeriod: 'biweekly',
    },
    // Shared income from the Casa space, so the Personal filter visibly
    // excludes it from the projection.
    sharedSpaceIncome: 200000,
    spaces: [
      {
        id: demoSpaceId,
        name: 'Casa',
        spaceType: 'family',
        ownerId: 'demo',
        householdId: null,
      },
    ],
    cards: [
      {
        id: demoCardId,
        userId: 'demo',
        name: 'Visa Demo',
        dueDay: 10,
        closingDay: 28,
        closingRuleType: 'fixed_day',
        closingOrdinal: null,
        closingWeekday: null,
        dueOffsetDays: null,
        colorHex: '#0F766E',
        network: 'visa',
        spaceId: null,
      },
      {
        id: demoSharedCardId,
        userId: 'demo',
        name: 'Mastercard Casa',
        dueDay: 15,
        closingDay: 30,
        closingRuleType: 'fixed_day',
        closingOrdinal: null,
        closingWeekday: null,
        dueOffsetDays: null,
        colorHex: '#B45309',
        network: 'mastercard',
        spaceId: demoSpaceId,
      },
    ],
    plans: [
      {
        id: demoPlanId,
        paymentMethodId: demoCardId,
        spaceId: null,
        paymentDateId: null,
        description: 'Internet Fibra',
        category: 'Servicios',
        purchaseDate: null,
        kind: 'fixed',
        installmentAmount: 45000,
        totalInstallments: 1,
        startYear: year,
        startMonth: month,
        startInstallment: 1,
        endedAtKey: null,
        indexType: 'none',
        indexPeriodMonths: null,
      },
      {
        id: demoPlan2Id,
        paymentMethodId: demoCardId,
        spaceId: null,
        paymentDateId: null,
        description: 'Notebook (6 cuotas)',
        category: 'Tecnología',
        purchaseDate: null,
        kind: 'installments',
        installmentAmount: 120000,
        totalInstallments: 6,
        startYear: year,
        startMonth: month,
        startInstallment: 1,
        endedAtKey: null,
        indexType: 'none',
        indexPeriodMonths: null,
      },
      {
        id: demoSharedPlanId,
        paymentMethodId: demoSharedCardId,
        spaceId: demoSpaceId,
        paymentDateId: null,
        description: 'Alquiler Casa',
        category: 'Vivienda',
        purchaseDate: null,
        kind: 'fixed',
        installmentAmount: 150000,
        totalInstallments: 1,
        startYear: year,
        startMonth: month,
        startInstallment: 1,
        endedAtKey: null,
        indexType: 'none',
        indexPeriodMonths: null,
      },
    ],
    installments: [
      {
        id: 'demo-inst-1',
        planId: demoPlan2Id,
        paymentMethodId: demoCardId,
        year,
        month,
        installmentNumber: 1,
        amount: 120000,
        isPaid: false,
      },
    ],
    workEntriesByMonth: {
      [key]: getWorkingDaysInMonth(year, month, base.holidaysByMonth[key] ?? [])
        .slice(0, 10)
        .map((d) => ({
          id: `demo-w-${key}-${d}`,
          day: d,
          inTime: '07:00',
          outTime: '17:00',
          hours: 10,
          notes: '',
        })),
    },
  };
}

export async function fetchArgentinaDatosIndices(): Promise<IndexRateRecord[]> {
  const results: IndexRateRecord[] = [];
  const endpoints: { name: 'ipc' | 'icl'; url: string }[] = [
    { name: 'ipc', url: 'https://api.argentinadatos.com/v1/finanzas/indices/inflacion' },
    { name: 'icl', url: 'https://api.argentinadatos.com/v1/finanzas/indices/icl' },
  ];

  for (const ep of endpoints) {
    try {
      const resp = await fetch(ep.url);
      if (!resp.ok) continue;
      const rows = (await resp.json()) as { fecha: string; valor: number }[];
      for (const row of rows.slice(-6)) {
        const [y, m] = row.fecha.split('-').map(Number);
        if (y && m && Number.isFinite(row.valor)) {
          results.push({ indexName: ep.name, year: y, month: m, value: row.valor });
        }
      }
    } catch {
      // Fallback handled by caller
    }
  }
  return results;
}

export interface MonotributoCategory {
  categoria: string;
  total: number;
}

export type IibbProvinceId = 'none' | 'arba_servicios' | 'caba_agip' | 'chaco_atp';

export const IIBB_PROVINCES: { id: IibbProvinceId; label: string; amounts: Record<string, number> }[] = [
  {
    id: 'arba_servicios',
    label: 'Buenos Aires (ARBA · Servicios)',
    amounts: {
      A: 11505, B: 18720, C: 29260, D: 40685, E: 53850,
      F: 76250, G: 103490, H: 179010, I: 229420, J: 302140, K: 420750,
    },
  },
  {
    id: 'caba_agip',
    label: 'CABA (AGIP)',
    amounts: {
      A: 30025, B: 43990, C: 61675, D: 76570, E: 90070,
      F: 112880, G: 134990, H: 204810, I: 229250, J: 262530, K: 316525,
    },
  },
  {
    id: 'chaco_atp',
    label: 'Chaco (ATP)',
    amounts: {
      A: 10416, B: 16686, C: 24125, D: 38587, E: 51527,
      F: 64410, G: 77281, H: 115675, I: 138278, J: 161857, K: 187053,
    },
  },
  {
    id: 'none',
    label: 'Solo Nacional (sin IIBB)',
    amounts: {},
  },
];

export function getIibbForCategory(provinceId: IibbProvinceId, categoria: string): number {
  const prov = IIBB_PROVINCES.find((p) => p.id === provinceId);
  return prov?.amounts[categoria.toUpperCase()] ?? 0;
}

export async function fetchMonotributoCategories(): Promise<MonotributoCategory[]> {
  try {
    const resp = await fetch('https://categoriasmonotributo.com.ar/datos/categorias-vigentes.json');
    if (!resp.ok) return [];
    const json = (await resp.json()) as {
      categorias?: Array<{
        categoria?: string;
        total_mensual?: { servicios?: number; venta_cosas_muebles?: number };
      }>;
    };
    const list = json.categorias ?? [];
    return list
      .filter((c) => c.categoria)
      .map((c) => ({
        categoria: String(c.categoria),
        total: Number(c.total_mensual?.servicios ?? c.total_mensual?.venta_cosas_muebles ?? 0),
      }));
  } catch {
    return [];
  }
}

export async function loadKuotaFromSupabase(
  userId: string,
  year: number,
  month: number,
): Promise<Partial<KuotaState>> {
  if (!supabase) return {};

  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;

  const [
    profileRes,
    spacesRes,
    cardsRes,
    payDatesRes,
    payDateCardsRes,
    plansRes,
    instRes,
    fixedValRes,
    fixedCardRes,
    incomeItemsRes,
    sideJobsRes,
    sideJobEntriesRes,
    spaceInvitesRes,
    sharedBalancesRes,
    sharedProfilesRes,
    auditRes,
    salaryMonthStatesRes,
  ] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    supabase.from('payment_spaces').select('*'),
    supabase.from('payment_methods').select('*').eq('is_active', true),
    supabase.from('payment_dates').select('*').order('day_of_month'),
    supabase.from('payment_date_cards').select('*'),
    supabase.from('expense_plans').select('*'),
    supabase.from('expense_installments').select('*').eq('year', year).eq('month', month),
    supabase.from('fixed_expense_values').select('*'),
    supabase.from('fixed_expense_card_overrides').select('*').eq('year', year).eq('month', month),
    supabase.from('income_items').select('*'),
    supabase.from('side_jobs').select('*'),
    supabase.from('side_job_entries').select('*'),
    supabase.from('space_invites').select('*'),
    supabase
      .from('monthly_balances')
      .select(
        'user_id, year, month, expected_salary, actual_salary_override, q1_income, q2_income, extras_income, extras_wave1_income, extras_wave2_income, space_id',
      )
      .neq('user_id', userId),
    supabase.from('profiles').select('id, full_name').neq('id', userId),
    supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(20),
    supabase.from('salary_month_states').select('*').eq('user_id', userId),
  ]);

  const queryErrors = [
    profileRes,
    spacesRes,
    cardsRes,
    payDatesRes,
    payDateCardsRes,
    plansRes,
    instRes,
    fixedValRes,
    fixedCardRes,
    incomeItemsRes,
    sideJobsRes,
    sideJobEntriesRes,
    spaceInvitesRes,
    sharedBalancesRes,
    sharedProfilesRes,
    auditRes,
    salaryMonthStatesRes,
  ]
    .filter((r) => r.error)
    .map((r) => r.error!.message);

  if (queryErrors.length > 0) {
    console.error('[kuota] Error loading from Supabase:', queryErrors);
  }

  const partial: Partial<KuotaState> = {};

  if (profileRes.data) {
    partial.profile = {
      fullName: profileRes.data.full_name ?? '',
      currency: profileRes.data.currency ?? 'ARS',
      currencyFormat: profileRes.data.currency_format ?? 'es-AR',
      defaultHourlyRate: Number(profileRes.data.default_hourly_rate ?? 7500),
      defaultStartTime: profileRes.data.default_start_time ?? '07:00',
      defaultEndTime: profileRes.data.default_end_time ?? '17:00',
      includeHolidaysInAuto: Boolean(profileRes.data.include_holidays_in_auto ?? false),
      salaryEnabled: Boolean(profileRes.data.salary_enabled ?? false),
      payPeriod: (profileRes.data.pay_period as PayPeriodType) ?? 'biweekly',
      avatarUrl: profileRes.data.avatar_url ?? null,
      carryOverByMonth: sanitizeCarryOverByMonth(profileRes.data.carry_over_by_month),
    };
  }

  if (spacesRes.data) {
    partial.spaces = spacesRes.data.map((s) => ({
      id: s.id,
      name: s.name,
      spaceType: s.space_type,
      ownerId: s.owner_id,
      householdId: s.household_id,
    }));
  }

  if (cardsRes.data) {
    partial.cards = cardsRes.data.map((c) => ({
      id: c.id,
      userId: c.user_id,
      name: c.name,
      dueDay: c.due_day,
      closingDay: c.closing_day,
      closingRuleType: c.closing_rule_type ?? 'fixed_day',
      closingOrdinal: c.closing_ordinal,
      closingWeekday: c.closing_weekday,
      dueOffsetDays: c.due_offset_days,
      colorHex: c.color_hex,
      network: (c.network as CardNetwork) ?? 'other',
      spaceId: c.space_id ?? null,
    }));
  }

  if (payDatesRes.data) {
    const links = payDateCardsRes.data ?? [];
    partial.paymentDates = payDatesRes.data.map((pd) => ({
      id: pd.id,
      userId: pd.user_id,
      isOwn: pd.user_id === userId,
      dayOfMonth: pd.day_of_month,
      label: pd.label || `Cobro ${pd.day_of_month}`,
      cardIds: links.filter((l) => l.payment_date_id === pd.id).map((l) => l.payment_method_id),
    }));
  }

  if (plansRes.data) {
    partial.plans = plansRes.data.map((p) => ({
      id: p.id,
      paymentMethodId: p.payment_method_id,
      spaceId: p.space_id ?? null,
      paymentDateId: p.payment_date_id ?? null,
      description: p.description,
      category: p.category,
      purchaseDate: p.purchase_date ?? null,
      kind: p.kind ?? (p.is_recurring_fixed ? 'fixed' : p.total_installments > 1 ? 'installments' : 'single'),
      installmentAmount: Number(p.installment_amount),
      totalInstallments: p.total_installments,
      startYear: p.start_year,
      startMonth: p.start_month,
      startInstallment: p.start_installment,
      endedAtKey: p.ended_at_key ?? null,
      indexType: p.index_type ?? 'none',
      indexPeriodMonths: p.index_period_months ?? null,
    }));
  }

  if (instRes.data) {
    partial.installments = instRes.data.map((i) => ({
      id: i.id,
      planId: i.plan_id,
      paymentMethodId: i.payment_method_id,
      year: i.year,
      month: i.month,
      installmentNumber: i.installment_number,
      amount: Number(i.amount),
      isPaid: i.is_paid,
    }));
  }

  if (fixedValRes.data) {
    partial.fixedValues = fixedValRes.data.map((fv) => ({
      id: fv.id,
      planId: fv.plan_id,
      effectiveYear: fv.effective_year,
      effectiveMonth: fv.effective_month,
      amount: Number(fv.amount),
      source: fv.source,
    }));
  }

  if (fixedCardRes.data) {
    partial.fixedCardOverrides = fixedCardRes.data.map((fc) => ({
      id: fc.id,
      planId: fc.plan_id,
      year: fc.year,
      month: fc.month,
      paymentMethodId: fc.payment_method_id,
    }));
  }

  if (incomeItemsRes.data) {
    partial.incomeItems = incomeItemsRes.data.map((ii) => {
      const created = ii.created_at ? new Date(ii.created_at) : new Date();
      return {
        id: ii.id,
        name: ii.name,
        mode: ii.mode,
        value: Number(ii.value),
        isDefault: ii.is_default,
        quincena: ii.quincena,
        effectiveYear: ii.effective_year ?? created.getFullYear(),
        effectiveMonth: ii.effective_month ?? created.getMonth() + 1,
        endedAtKey: ii.ended_at_key ?? null,
      };
    });
  }

  if (sideJobsRes.data) {
    partial.sideJobs = sideJobsRes.data.map((sj) => ({
      id: sj.id,
      name: sj.name,
      client: sj.client ?? '',
      rateType: sj.rate_type === 'hourly' ? 'hourly' : 'fixed',
      defaultRate: Number(sj.default_rate ?? 0),
      payFrequency:
        sj.pay_frequency === 'weekly' ||
        sj.pay_frequency === 'biweekly' ||
        sj.pay_frequency === 'monthly'
          ? sj.pay_frequency
          : 'per_entry',
      payDay1: sj.pay_day_1 !== null && sj.pay_day_1 !== undefined ? Number(sj.pay_day_1) : null,
      payDay2: sj.pay_day_2 !== null && sj.pay_day_2 !== undefined ? Number(sj.pay_day_2) : null,
      payWeekday:
        sj.pay_weekday !== null && sj.pay_weekday !== undefined ? Number(sj.pay_weekday) : null,
      payInArrears: sj.pay_in_arrears !== undefined && sj.pay_in_arrears !== null ? Boolean(sj.pay_in_arrears) : true,
      currency: (sj.currency === 'USD' ? 'USD' : 'ARS') as 'ARS' | 'USD',
      isActive: sj.is_active !== undefined && sj.is_active !== null ? Boolean(sj.is_active) : true,
    }));
  }

  if (sideJobEntriesRes.data) {
    partial.sideJobEntries = sideJobEntriesRes.data.map((e) => ({
      id: e.id,
      sideJobId: e.side_job_id,
      description: e.description || e.notes || 'Trabajo aparte',
      rateType: Number(e.hours) > 0 ? 'hourly' : 'fixed',
      hours: Number(e.hours),
      hourlyRate: Number(e.hours) > 0 ? Number(e.amount) / Number(e.hours) : 0,
      amount: Number(e.amount),
      currency: (e.currency === 'USD' ? 'USD' : 'ARS') as 'ARS' | 'USD',
      collected: Boolean(e.collected ?? false),
      collectedAt: e.collected_at ?? null,
      entryDate: e.entry_date,
      expectedPayDate: e.expected_pay_date ?? null,
      notes: e.notes ?? '',
    }));
  }

  if (spaceInvitesRes.data) {
    partial.householdMembers = spaceInvitesRes.data
      .filter((inv) => inv.status !== 'declined')
      .map((inv) => ({
        id: inv.id,
        householdId: inv.space_id,
        spaceId: inv.space_id,
        email: inv.invited_email,
        role: inv.role ?? 'editor',
        status: inv.status === 'accepted' ? 'active' : 'pending',
        inviterName: inv.inviter_name ?? '',
        inviterEmail: inv.inviter_email ?? '',
      }));
  }

  if (sharedBalancesRes.data) {
    const nameByUserId = new Map<string, string>();
    for (const p of sharedProfilesRes.data ?? []) {
      if (p.full_name) nameByUserId.set(p.id, p.full_name);
    }

    let q1Sum = 0;
    let q2Sum = 0;
    let extrasSum = 0;
    let extrasWave1Sum = 0;
    let extrasWave2Sum = 0;
    let prevQ2Sum = 0;
    const breakdownMap = new Map<string, SharedSalaryBreakdownItem>();
    const byMonth: Record<string, number> = {};

    for (const row of sharedBalancesRes.data) {
      const uid = row.user_id as string;
      const q1 = Number(row.q1_income ?? 0);
      const q2 = Number(row.q2_income ?? 0);
      const extras = Number(row.extras_income ?? 0);
      const extrasWave1Raw = Number(row.extras_wave1_income ?? 0);
      const extrasWave2Raw = Number(row.extras_wave2_income ?? 0);
      const fallback = Number(row.actual_salary_override ?? row.expected_salary ?? 0);

      const hasWaveSplit = extrasWave1Raw > 0 || extrasWave2Raw > 0;
      const totalExtrasRow = extras > 0 ? extras : extrasWave1Raw + extrasWave2Raw;
      const rowExtrasWave1 = extrasWave1Raw;
      const rowExtrasWave2 = hasWaveSplit ? extrasWave2Raw : totalExtrasRow;
      const effectiveFallback = q1 === 0 && q2 === 0 && totalExtrasRow === 0 ? fallback : 0;
      const rowExtrasTotal = totalExtrasRow + effectiveFallback;
      const rowExtrasWave2Total = rowExtrasWave2 + effectiveFallback;

      if (q1 > 0 || q2 > 0 || rowExtrasTotal > 0) {
        const mKey = getMonthKey(row.year, row.month);
        byMonth[mKey] = (byMonth[mKey] ?? 0) + q1 + q2 + rowExtrasTotal;
      }

      if (row.year === year && row.month === month) {
        q1Sum += q1;
        q2Sum += q2;
        extrasSum += rowExtrasTotal;
        extrasWave1Sum += rowExtrasWave1;
        extrasWave2Sum += rowExtrasWave2Total;
        const entry = breakdownMap.get(uid) ?? {
          userId: uid,
          name: nameByUserId.get(uid) || 'Miembro compartido',
          prevMonthQ2: 0,
          currentMonthQ1: 0,
          currentMonthQ2: 0,
          extras: 0,
          extrasWave1: 0,
          extrasWave2: 0,
        };
        entry.currentMonthQ1 += q1;
        entry.currentMonthQ2 += q2;
        entry.extras += rowExtrasTotal;
        entry.extrasWave1 += rowExtrasWave1;
        entry.extrasWave2 += rowExtrasWave2Total;
        breakdownMap.set(uid, entry);
      } else if (row.year === prevYear && row.month === prevMonth) {
        const rowPrevQ2 = q2 > 0 ? q2 : effectiveFallback;
        prevQ2Sum += rowPrevQ2;
        const entry = breakdownMap.get(uid) ?? {
          userId: uid,
          name: nameByUserId.get(uid) || 'Miembro compartido',
          prevMonthQ2: 0,
          currentMonthQ1: 0,
          currentMonthQ2: 0,
          extras: 0,
          extrasWave1: 0,
          extrasWave2: 0,
        };
        entry.prevMonthQ2 += rowPrevQ2;
        breakdownMap.set(uid, entry);
      }
    }

    partial.sharedCurrentMonthQ1Income = q1Sum;
    partial.sharedCurrentMonthQ2Income = q2Sum;
    partial.sharedExtrasIncome = extrasSum;
    partial.sharedExtrasWave1Income = extrasWave1Sum;
    partial.sharedExtrasWave2Income = extrasWave2Sum;
    partial.sharedPrevMonthQ2Income = prevQ2Sum;
    partial.sharedSpaceIncome = q1Sum + q2Sum + extrasSum;
    partial.sharedSalaryBreakdown = Array.from(breakdownMap.values());
    partial.sharedMonthlyIncomeByMonth = byMonth;
  }

  if (auditRes.data) {
    partial.auditLogs = auditRes.data.map((a) => ({
      id: a.id,
      action: a.action,
      entity: a.entity,
      createdAt: a.created_at,
    }));
  }

  if (salaryMonthStatesRes.data && salaryMonthStatesRes.data.length > 0) {
    const workEntriesByMonth: Record<string, WorkEntryRecord[]> = {};
    const salaryPeriodsByMonth: Record<string, SalaryPeriodSettlement[]> = {};
    const holidaysByMonth: Record<string, number[]> = {};
    const salaryHistory: Record<string, SalaryMonthSnapshot> = {};

    for (const row of salaryMonthStatesRes.data) {
      const mk = String(row.month_key);
      if (Array.isArray(row.entries)) {
        workEntriesByMonth[mk] = row.entries as WorkEntryRecord[];
      }
      if (Array.isArray(row.periods)) {
        salaryPeriodsByMonth[mk] = row.periods as SalaryPeriodSettlement[];
      }
      if (Array.isArray(row.holidays)) {
        holidaysByMonth[mk] = row.holidays as number[];
      }
      if (row.snapshot && typeof row.snapshot === 'object') {
        salaryHistory[mk] = row.snapshot as SalaryMonthSnapshot;
      }
    }

    partial.workEntriesByMonth = workEntriesByMonth;
    partial.salaryPeriodsByMonth = salaryPeriodsByMonth;
    partial.holidaysByMonth = holidaysByMonth;
    partial.salaryHistory = salaryHistory;
  }

  return partial;
}

export async function saveSalaryMonthStateToSupabase(
  userId: string,
  monthKey: string,
  payload: {
    entries?: WorkEntryRecord[];
    periods?: SalaryPeriodSettlement[];
    holidays?: number[];
    snapshot?: SalaryMonthSnapshot | null;
  },
): Promise<void> {
  if (!supabase || !userId || userId === 'me') return;
  const { error } = await supabase.from('salary_month_states').upsert(
    {
      user_id: userId,
      month_key: monthKey,
      entries: payload.entries ?? [],
      periods: payload.periods ?? [],
      holidays: payload.holidays ?? null,
      snapshot: payload.snapshot ?? null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,month_key' },
  );
  if (error) {
    console.error('[kuota] Error saving salary_month_states:', monthKey, error);
    throw error;
  }
}
