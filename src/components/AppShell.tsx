import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  LayoutDashboard,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Users,
} from 'lucide-react';
import { es } from '../i18n/es';
import {
  calculateFullSalarySummary,
  calculateHoursFromTimes,
  getPeriodIndexForDay,
  getPreviousYearMonth,
  getWorkingDaysInMonth,
  resolveBillingStartMonth,
  resolveFixedAmountForMonth,
  type PayPeriodType,
} from '../lib/calculations';
import {
  createDemoState,
  createEmptyState,
  fetchArgentinaDatosIndices,
  fetchMonotributoCategories,
  getDefaultArgentinaHolidays,
  getMonthKey,
  isFixedPlanActiveInMonth,
  isIncomeItemActiveInMonth,
  loadKuotaFromSupabase,
  saveSalaryMonthStateToSupabase,
  setCarryOverForMonth,
  type ExpenseKind,
  type IndexType,
  type KuotaState,
  type SalaryMonthSnapshot,
  type SalaryPeriodSettlement,
  type SideJobEntryRecord,
  type SideJobRecord,
  type UserProfileSettings,
  type WorkEntryRecord,
} from '../lib/kuotaStore';
import {
  computeExpectedPayDate,
  createDefaultSideJobRecord,
  resolveSideJobId,
  sanitizeCachedSideJobEntries,
  sanitizeCachedSideJobs,
  submitSideJobEntry,
  summarizeSideJobsForMonth,
  type InFlightDefaultSideJob,
} from '../lib/sideJobs';
import { supabase } from '../lib/supabase';
import { getSupabaseErrorMessage } from '../lib/supabaseError';
import { ACCENT_THEMES, type AccentId } from '../lib/theme';
import { AnalyticsView } from './AnalyticsView';
import { CardsView } from './CardsView';
import { DashboardView } from './DashboardView';
import { FamilySpacesView } from './FamilySpacesView';
import { KuotaLogo } from './KuotaLogo';
import { PaymentsView } from './PaymentsView';
import { ProfileModal } from './ProfileModal';
import { SalaryView } from './SalaryView';
import { SettingsView } from './SettingsView';

export type NavSection =
  | 'dashboard'
  | 'salary'
  | 'family'
  | 'payments'
  | 'cards'
  | 'analytics'
  | 'settings';

const SECTION_TO_PATH: Record<NavSection, string> = {
  dashboard: '/inicio',
  salary: '/sueldo',
  payments: '/pagos',
  cards: '/tarjetas',
  family: '/espacios',
  analytics: '/analiticas',
  settings: '/configuracion',
};

function getSectionFromPath(pathname: string): NavSection {
  const clean = pathname.replace(/\/+$/, '').toLowerCase();
  const match = (Object.entries(SECTION_TO_PATH) as [NavSection, string][]).find(
    ([, path]) => path === clean,
  );
  return match ? match[0] : 'dashboard';
}

interface AppShellProps {
  userEmail: string;
  isDemo: boolean;
  accentId: AccentId;
  onChangeAccent: (id: AccentId) => void;
  onSignOut: () => void;
}

const NAV_ITEMS: { id: NavSection; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: es.nav.dashboard, icon: LayoutDashboard },
  { id: 'salary', label: es.nav.salary, icon: Clock },
  { id: 'payments', label: es.nav.payments, icon: Calendar },
  { id: 'cards', label: es.nav.cards, icon: CreditCard },
  { id: 'family', label: es.nav.family, icon: Users },
  { id: 'analytics', label: es.nav.analytics, icon: BarChart3 },
  { id: 'settings', label: es.nav.settings, icon: Settings },
];

export function AppShell({
  userEmail,
  isDemo,
  accentId,
  onChangeAccent,
  onSignOut,
}: AppShellProps) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [activeSection, setActiveSection] = useState<NavSection>(() =>
    getSectionFromPath(window.location.pathname),
  );
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [currentUserId, setCurrentUserId] = useState<string>(isDemo ? 'me' : '');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(!isDemo && Boolean(supabase));
  const pendingSalarySavesRef = useRef<Record<string, number>>({});
  const invoicingLockRef = useRef<Record<string, boolean>>({});
  const pendingDefaultSideJobRef = useRef<InFlightDefaultSideJob | null>(null);
  const loadSeqRef = useRef(0);

  const navigateToSection = (section: NavSection) => {
    setActiveSection(section);
    const targetPath = SECTION_TO_PATH[section];
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
  };

  useEffect(() => {
    const onPopState = () => {
      setActiveSection(getSectionFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    if (window.location.pathname === '/' || window.location.pathname === '') {
      window.history.replaceState({}, '', SECTION_TO_PATH.dashboard);
    }
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const cacheKey = isDemo
    ? 'kuota_salary_cache_demo'
    : currentUserId
      ? `kuota_salary_cache_${currentUserId}`
      : null;

  const [state, setState] = useState<KuotaState>(() => {
    const base = isDemo
      ? createDemoState(now.getFullYear(), now.getMonth() + 1)
      : createEmptyState(now.getFullYear(), now.getMonth() + 1);
    if (isDemo) {
      try {
        const raw = localStorage.getItem('kuota_salary_cache_demo');
        if (raw) {
          const cached = JSON.parse(raw) as Partial<KuotaState>;
          const sideJobs =
            cached.sideJobs !== undefined
              ? sanitizeCachedSideJobs(cached.sideJobs)
              : base.sideJobs;
          const sideJobEntries =
            cached.sideJobEntries !== undefined
              ? sanitizeCachedSideJobEntries(cached.sideJobEntries, sideJobs)
              : base.sideJobEntries;
          return { ...base, ...cached, sideJobs, sideJobEntries };
        }
      } catch {
        // ignore cache errors
      }
    }
    return base;
  });

  useEffect(() => {
    if (!cacheKey) return;
    try {
      localStorage.setItem(
        cacheKey,
        JSON.stringify({
          incomeItems: state.incomeItems,
          workEntriesByMonth: state.workEntriesByMonth,
          holidaysByMonth: state.holidaysByMonth,
          salaryPeriodsByMonth: state.salaryPeriodsByMonth,
          salaryHistory: state.salaryHistory,
          sideJobs: state.sideJobs,
          sideJobEntries: state.sideJobEntries,
        }),
      );
    } catch {
      // ignore storage errors
    }
  }, [
    cacheKey,
    state.incomeItems,
    state.workEntriesByMonth,
    state.holidaysByMonth,
    state.salaryPeriodsByMonth,
    state.salaryHistory,
    state.sideJobs,
    state.sideJobEntries,
  ]);

  const accent = ACCENT_THEMES[accentId];

  const stateRef = useRef(state);
  stateRef.current = state;

  const notifyDbError = (action: string, error: unknown) => {
    const msg = getSupabaseErrorMessage(error);
    console.error(`[kuota] ${action}:`, error);
    setSyncError(`Error al guardar (${action}): ${msg}`);
  };

  const persistSalaryMonthState = async (
    targetMonthKey: string,
    payload: {
      entries: WorkEntryRecord[];
      periods: SalaryPeriodSettlement[];
      holidays: number[];
      snapshot: SalaryMonthSnapshot | null;
    },
  ) => {
    if (isDemo || !supabase) return;
    let uid = currentUserId;
    if (!uid || uid === 'me') {
      const { data } = await supabase.auth.getUser();
      uid = data.user?.id ?? '';
      if (uid) setCurrentUserId(uid);
    }
    if (!uid) return;
    pendingSalarySavesRef.current[targetMonthKey] =
      (pendingSalarySavesRef.current[targetMonthKey] ?? 0) + 1;
    try {
      await saveSalaryMonthStateToSupabase(uid, targetMonthKey, payload);
    } catch (err) {
      notifyDbError(`sueldo ${targetMonthKey}`, err);
    } finally {
      pendingSalarySavesRef.current[targetMonthKey] = Math.max(
        0,
        (pendingSalarySavesRef.current[targetMonthKey] ?? 1) - 1,
      );
    }
  };

  useEffect(() => {
    if (isDemo || !supabase) return;
    let cancelled = false;
    const seq = ++loadSeqRef.current;
    supabase.auth
      .getUser()
      .then(async ({ data, error }) => {
        if (error) throw error;
        const uid = data.user?.id;
        if (!uid || cancelled || seq !== loadSeqRef.current) return;
        setCurrentUserId(uid);
        const loaded = await loadKuotaFromSupabase(uid, year, month);
        if (cancelled || seq !== loadSeqRef.current) return;
        setState((prev) => {
          const mergeMonthRecord = <T,>(
            prevRec: Record<string, T>,
            loadedRec: Record<string, T> | undefined,
          ): Record<string, T> => {
            const next = { ...(loadedRec ?? {}) };
            for (const mk of Object.keys(pendingSalarySavesRef.current)) {
              if ((pendingSalarySavesRef.current[mk] ?? 0) > 0 && mk in prevRec) {
                next[mk] = prevRec[mk];
              }
            }
            return next;
          };

          return {
            ...prev,
            ...loaded,
            profile: loaded.profile ? { ...prev.profile, ...loaded.profile } : prev.profile,
            incomeItems: loaded.incomeItems ?? prev.incomeItems,
            workEntriesByMonth: mergeMonthRecord(prev.workEntriesByMonth, loaded.workEntriesByMonth),
            salaryPeriodsByMonth: mergeMonthRecord(
              prev.salaryPeriodsByMonth,
              loaded.salaryPeriodsByMonth,
            ),
            holidaysByMonth: mergeMonthRecord(prev.holidaysByMonth, loaded.holidaysByMonth),
            salaryHistory: mergeMonthRecord(prev.salaryHistory, loaded.salaryHistory),
            sideJobEntries: loaded.sideJobEntries ?? prev.sideJobEntries,
          };
        });
      })
      .catch((err) => {
        if (!cancelled) notifyDbError('cargar datos', err);
      })
      .finally(() => {
        if (!cancelled && seq === loadSeqRef.current) {
          setIsInitialLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo, year, month, reloadTick]);

  const shiftMonth = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth() + 1);
  };

  const monthKey = getMonthKey(year, month);
  const currentMonthEntries = useMemo(
    () => state.workEntriesByMonth[monthKey] ?? [],
    [state.workEntriesByMonth, monthKey],
  );
  const currentMonthHolidays =
    state.holidaysByMonth[monthKey] ?? getDefaultArgentinaHolidays(month);
  const currentMonthSettlements = useMemo(
    () =>
      state.salaryPeriodsByMonth[monthKey] ?? [
        {
          periodIndex: 1,
          hourlyRate: state.profile.defaultHourlyRate,
          extrasAmount: 0,
          invoiced: false,
          invoicedAmount: null,
          invoicedAt: null,
          extrasCollected: false,
          extrasCollectedAt: null,
        },
        {
          periodIndex: 2,
          hourlyRate: state.profile.defaultHourlyRate,
          extrasAmount: 0,
          invoiced: false,
          invoicedAmount: null,
          invoicedAt: null,
          extrasCollected: false,
          extrasCollectedAt: null,
        },
      ],
    [state.salaryPeriodsByMonth, monthKey, state.profile.defaultHourlyRate],
  );

  const sideJobsMonthSummary = useMemo(
    () => summarizeSideJobsForMonth(state.sideJobEntries, monthKey, state.profile.currency),
    [state.sideJobEntries, monthKey, state.profile.currency],
  );

  // Compute own monthly salary income (includes collected + pending side jobs for the pay month,
  // matching how Q1/Q2 salary is counted even before invoicing):
  // When payPeriod === 'monthly', month M's available salary comes from month M-1 (invoiced/collected in arrears).
  const ownMonthlyIncome = useMemo(() => {
    const sideJobsTotal = sideJobsMonthSummary.profileCurrency.total;

    const isMonthlyArrears = state.profile.payPeriod === 'monthly';
    const prevYM = getPreviousYearMonth(year, month);
    const targetYear = isMonthlyArrears ? prevYM.year : year;
    const targetMonth = isMonthlyArrears ? prevYM.month : month;
    const targetKey = getMonthKey(targetYear, targetMonth);
    const targetEntries = state.workEntriesByMonth[targetKey] ?? [];
    const targetSettlements = state.salaryPeriodsByMonth[targetKey] ?? [];

    if (!state.profile.salaryEnabled) {
      return sideJobsTotal;
    }
    const hasRealWallet = targetSettlements.some((s) => s.invoiced);
    if (hasRealWallet) {
      const walletSalary = targetSettlements.reduce(
        (acc, s) => acc + (s.invoiced ? (s.invoicedAmount ?? 0) : 0),
        0,
      );
      return walletSalary + sideJobsTotal;
    }
    const totalHours = targetEntries.reduce((acc, w) => acc + w.hours, 0);
    const activeItems = state.incomeItems.filter((ii) =>
      isIncomeItemActiveInMonth(ii, targetYear, targetMonth),
    );
    return calculateFullSalarySummary(
      totalHours,
      state.profile.defaultHourlyRate,
      activeItems,
      sideJobsTotal,
    ).grandTotal;
  }, [
    year,
    month,
    sideJobsMonthSummary.profileCurrency.total,
    state.profile.salaryEnabled,
    state.profile.payPeriod,
    state.workEntriesByMonth,
    state.salaryPeriodsByMonth,
    state.profile.defaultHourlyRate,
    state.incomeItems,
  ]);

  const monthlyIncome = ownMonthlyIncome + state.sharedSpaceIncome;

  const {
    ownPrevMonthQ2Income,
    ownCurrentMonthQ1Income,
    ownCurrentMonthQ2Income,
    ownSideJobsTotal,
    ownSideJobsWave1,
    ownSideJobsWave2,
    prevMonthQ2Income,
    currentMonthQ1Income,
    currentMonthQ2Income,
    extrasAndSharedIncome,
    wave1ExtrasIncome,
    wave2ExtrasIncome,
  } = useMemo(() => {
    const getPeriodIncome = (targetYear: number, targetMonth: number, periodIdx: number): number => {
      if (!state.profile.salaryEnabled) return 0;
      const key = getMonthKey(targetYear, targetMonth);
      const settlements = state.salaryPeriodsByMonth[key] ?? [];
      const settlement = settlements.find((s) => s.periodIndex === periodIdx);
      if (settlement?.invoiced) {
        return (
          (settlement.invoicedAmount ?? 0) +
          (settlement.extrasCollected ? settlement.extrasAmount : 0)
        );
      }
      const entries = state.workEntriesByMonth[key] ?? [];

      const dailyHours =
        calculateHoursFromTimes(state.profile.defaultStartTime, state.profile.defaultEndTime) || 10;
      const periodHours =
        entries.length > 0
          ? entries
              .filter((e) => getPeriodIndexForDay(e.day, state.profile.payPeriod) === periodIdx)
              .reduce((acc, e) => acc + e.hours, 0)
          : getWorkingDaysInMonth(
              targetYear,
              targetMonth,
              state.profile.includeHolidaysInAuto
                ? []
                : (state.holidaysByMonth[key] ?? getDefaultArgentinaHolidays(targetMonth)),
            ).filter((d) => getPeriodIndexForDay(d, state.profile.payPeriod) === periodIdx).length *
            dailyHours;
      const rate = settlement?.hourlyRate ?? state.profile.defaultHourlyRate;
      const basePay = periodHours * rate;
      let itemsSum = 0;
      for (const item of state.incomeItems) {
        if (!isIncomeItemActiveInMonth(item, targetYear, targetMonth)) continue;
        if (state.profile.payPeriod !== 'monthly' && item.quincena !== periodIdx) continue;
        itemsSum += item.mode === 'fixed' ? item.value : (basePay * item.value) / 100;
      }
      return basePay + itemsSum + (settlement?.extrasAmount ?? 0);
    };

    const { year: prevYear, month: prevMonth } = getPreviousYearMonth(year, month);
    const lastPeriodIdx =
      state.profile.payPeriod === 'monthly'
        ? 1
        : state.profile.payPeriod === 'weekly'
          ? 4
          : 2;

    const sideJobsTotal = sideJobsMonthSummary.profileCurrency.total;
    const sideJobsWave1 = sideJobsMonthSummary.profileCurrency.wave1Total;
    const sideJobsWave2 = sideJobsMonthSummary.profileCurrency.wave2Total;

    const ownPrevQ2 = getPeriodIncome(prevYear, prevMonth, lastPeriodIdx);
    const ownQ1 = state.profile.payPeriod === 'monthly' ? 0 : getPeriodIncome(year, month, 1);
    const ownQ2 = state.profile.payPeriod === 'monthly' ? 0 : getPeriodIncome(year, month, 2);

    const w1Extras = sideJobsWave1 + state.sharedExtrasWave1Income;
    const w2Extras = sideJobsWave2 + state.sharedExtrasWave2Income;

    return {
      ownPrevMonthQ2Income: ownPrevQ2,
      ownCurrentMonthQ1Income: ownQ1,
      ownCurrentMonthQ2Income: ownQ2,
      ownSideJobsTotal: sideJobsTotal,
      ownSideJobsWave1: sideJobsWave1,
      ownSideJobsWave2: sideJobsWave2,
      prevMonthQ2Income: ownPrevQ2 + state.sharedPrevMonthQ2Income,
      currentMonthQ1Income: ownQ1 + state.sharedCurrentMonthQ1Income,
      currentMonthQ2Income: ownQ2 + state.sharedCurrentMonthQ2Income,
      extrasAndSharedIncome: sideJobsTotal + state.sharedExtrasIncome,
      wave1ExtrasIncome: w1Extras,
      wave2ExtrasIncome: w2Extras,
    };
  }, [
    year,
    month,
    sideJobsMonthSummary.profileCurrency.total,
    sideJobsMonthSummary.profileCurrency.wave1Total,
    sideJobsMonthSummary.profileCurrency.wave2Total,
    state.salaryPeriodsByMonth,
    state.workEntriesByMonth,
    state.profile.salaryEnabled,
    state.profile.payPeriod,
    state.profile.defaultHourlyRate,
    state.profile.defaultStartTime,
    state.profile.defaultEndTime,
    state.profile.includeHolidaysInAuto,
    state.holidaysByMonth,
    state.incomeItems,
    state.sharedPrevMonthQ2Income,
    state.sharedCurrentMonthQ1Income,
    state.sharedCurrentMonthQ2Income,
    state.sharedExtrasIncome,
    state.sharedExtrasWave1Income,
    state.sharedExtrasWave2Income,
  ]);

  // Sync own monthly income to monthly_balances so shared space partners can see it.
  // Also syncs when salaryEnabled is false as long as side jobs total > 0.
  useEffect(() => {
    if (isDemo || !supabase) return;
    const sharedSpace = state.spaces.find((s) => s.spaceType !== 'personal');
    if (!sharedSpace) return;
    supabase.auth.getUser().then(({ data }) => {
      const uid = data.user?.id;
      if (!uid || !supabase) return;
      const shouldSyncBalance =
        (state.profile.salaryEnabled && ownMonthlyIncome > 0) ||
        ownSideJobsTotal > 0;
      if (!shouldSyncBalance) {
        supabase
          .from('monthly_balances')
          .delete()
          .eq('user_id', uid)
          .eq('year', year)
          .eq('month', month)
          .then(() => {});
        return;
      }
      supabase
        .from('monthly_balances')
        .upsert(
          {
            user_id: uid,
            year,
            month,
            expected_salary: ownMonthlyIncome,
            q1_income: ownCurrentMonthQ1Income,
            q2_income: ownCurrentMonthQ2Income,
            extras_income: ownSideJobsTotal,
            extras_wave1_income: ownSideJobsWave1,
            extras_wave2_income: ownSideJobsWave2,
            space_id: sharedSpace.id,
          },
          { onConflict: 'user_id,year,month' },
        )
        .then(() => {});
    });
  }, [
    isDemo,
    ownMonthlyIncome,
    ownCurrentMonthQ1Income,
    ownCurrentMonthQ2Income,
    ownSideJobsTotal,
    ownSideJobsWave1,
    ownSideJobsWave2,
    state.profile.salaryEnabled,
    state.spaces,
    year,
    month,
  ]);

  // Compute card totals for DashboardView
  const { cardTotals, fixedNoCardTotal, fixedNoCardPaid, noCardItems } = useMemo(() => {
    const map = new Map<string, { total: number; paid: number }>();
    let noCardTotal = 0;
    let noCardPaid = 0;
    const noCardList: {
      id: string;
      description: string;
      total: number;
      paid: number;
      paymentDateId: string | null;
    }[] = [];

    for (const inst of state.installments) {
      if (inst.year !== year || inst.month !== month) continue;
      const plan = state.plans.find((p) => p.id === inst.planId);
      if (plan?.kind === 'fixed') continue;
      const amt = inst.amount;
      const effectiveCardId = inst.paymentMethodId;
      if (!effectiveCardId) {
        noCardTotal += amt;
        if (inst.isPaid) noCardPaid += amt;
        noCardList.push({
          id: inst.id,
          description: plan?.description ?? 'Sin tarjeta',
          total: amt,
          paid: inst.isPaid ? amt : 0,
          paymentDateId: plan?.paymentDateId ?? null,
        });
      } else {
        const prev = map.get(effectiveCardId) ?? { total: 0, paid: 0 };
        map.set(effectiveCardId, {
          total: prev.total + amt,
          paid: prev.paid + (inst.isPaid ? amt : 0),
        });
      }
    }

    for (const plan of state.plans) {
      if (!isFixedPlanActiveInMonth(plan, year, month)) continue;
      const amt = resolveFixedAmountForMonth(
        plan,
        state.fixedValues.filter((v) => v.planId === plan.id),
        state.indexRates,
        year,
        month,
      );
      const override = state.fixedCardOverrides.find(
        (o) => o.planId === plan.id && o.year === year && o.month === month,
      );
      const effectiveCardId = override ? override.paymentMethodId : plan.paymentMethodId;
      const existingInst = state.installments.find(
        (i) => i.planId === plan.id && i.year === year && i.month === month,
      );
      const isPaid = existingInst?.isPaid ?? false;
      if (!effectiveCardId) {
        noCardTotal += amt;
        if (isPaid) noCardPaid += amt;
        noCardList.push({
          id: plan.id,
          description: plan.description,
          total: amt,
          paid: isPaid ? amt : 0,
          paymentDateId: plan.paymentDateId ?? null,
        });
      } else {
        const prev = map.get(effectiveCardId) ?? { total: 0, paid: 0 };
        map.set(effectiveCardId, {
          total: prev.total + amt,
          paid: prev.paid + (isPaid ? amt : 0),
        });
      }
    }

    return {
      cardTotals: state.cards.map((card) => {
        const t = map.get(card.id) ?? { total: 0, paid: 0 };
        return { card, total: t.total, paid: t.paid };
      }),
      fixedNoCardTotal: noCardTotal,
      fixedNoCardPaid: noCardPaid,
      noCardItems: noCardList,
    };
  }, [state.installments, state.plans, state.fixedValues, state.fixedCardOverrides, state.indexRates, state.cards, year, month]);

  // Handlers
  const handleUpdateProfile = (next: Partial<UserProfileSettings>) => {
    setState((prev) => ({ ...prev, profile: { ...prev.profile, ...next } }));
    if (!isDemo && supabase) {
      supabase.auth.getUser().then(({ data }) => {
        const uid = data.user?.id;
        if (!uid || !supabase) return;
        const dbPatch: Record<string, unknown> = { id: uid };
        if (next.fullName !== undefined) dbPatch.full_name = next.fullName;
        if (next.currency !== undefined) dbPatch.currency = next.currency;
        if (next.currencyFormat !== undefined) dbPatch.currency_format = next.currencyFormat;
        if (next.defaultHourlyRate !== undefined) dbPatch.default_hourly_rate = next.defaultHourlyRate;
        if (next.defaultStartTime !== undefined) dbPatch.default_start_time = next.defaultStartTime;
        if (next.defaultEndTime !== undefined) dbPatch.default_end_time = next.defaultEndTime;
        if (next.includeHolidaysInAuto !== undefined)
          dbPatch.include_holidays_in_auto = next.includeHolidaysInAuto;
        if (next.payPeriod !== undefined) dbPatch.pay_period = next.payPeriod;
        if (next.salaryEnabled !== undefined) dbPatch.salary_enabled = next.salaryEnabled;
        if (next.avatarUrl !== undefined) dbPatch.avatar_url = next.avatarUrl;
        if (next.carryOverByMonth !== undefined)
          dbPatch.carry_over_by_month = next.carryOverByMonth;

        supabase
          .from('profiles')
          .upsert(dbPatch, { onConflict: 'id' })
          .then(({ error }) => {
            if (error) notifyDbError('perfil', error);
          });
      });
    }
  };

  const handleSetCarryOverForMonth = (targetMonthKey: string, val: number | null) => {
    const nextMap = setCarryOverForMonth(
      stateRef.current.profile.carryOverByMonth,
      targetMonthKey,
      val,
    );
    handleUpdateProfile({ carryOverByMonth: nextMap });
  };

  const handleToggleInstallmentPaid = (installmentId: string) => {
    if (installmentId.startsWith('fixed:')) {
      const planId = installmentId.split(':')[1];
      const plan = state.plans.find((p) => p.id === planId);
      if (!plan) return;
      const amt = resolveFixedAmountForMonth(
        plan,
        state.fixedValues.filter((v) => v.planId === plan.id),
        state.indexRates,
        year,
        month,
      );
      const override = state.fixedCardOverrides.find(
        (o) => o.planId === plan.id && o.year === year && o.month === month,
      );
      const effectiveCardId = override ? override.paymentMethodId : plan.paymentMethodId;
      const newId = crypto.randomUUID();
      setState((prev) => ({
        ...prev,
        installments: [
          ...prev.installments,
          {
            id: newId,
            planId: plan.id,
            paymentMethodId: effectiveCardId,
            year,
            month,
            installmentNumber: 1,
            amount: amt,
            isPaid: true,
          },
        ],
      }));
      if (!isDemo && supabase) {
        supabase.auth.getUser().then(({ data }) => {
          const uid = data.user?.id;
          if (!uid || !supabase) return;
          supabase
            .from('expense_installments')
            .upsert(
              {
                id: newId,
                plan_id: plan.id,
                user_id: uid,
                payment_method_id: effectiveCardId,
                year,
                month,
                installment_number: 1,
                amount: amt,
                is_paid: true,
              },
              { onConflict: 'plan_id,year,month,installment_number' },
            )
            .then(() => {});
        });
      }
      return;
    }

    setState((prev) => ({
      ...prev,
      installments: prev.installments.map((i) =>
        i.id === installmentId ? { ...i, isPaid: !i.isPaid } : i,
      ),
    }));
    if (!isDemo && supabase) {
      const target = state.installments.find((i) => i.id === installmentId);
      if (target) {
        supabase
          .from('expense_installments')
          .update({ is_paid: !target.isPaid })
          .eq('id', installmentId)
          .then(() => {});
      }
    }
  };

  const handleToggleCardPaid = (cardId: string | null, markPaid: boolean) => {
    const getEffectiveCardId = (inst: { planId: string; paymentMethodId: string | null }) => {
      const override = state.fixedCardOverrides.find(
        (o) => o.planId === inst.planId && o.year === year && o.month === month,
      );
      return override ? override.paymentMethodId : inst.paymentMethodId;
    };

    const affectedIds = state.installments
      .filter((i) => i.year === year && i.month === month && getEffectiveCardId(i) === cardId)
      .map((i) => i.id);

    const missingFixedInsts = markPaid
      ? state.plans
          .filter((plan) => {
            if (!isFixedPlanActiveInMonth(plan, year, month)) return false;
            const override = state.fixedCardOverrides.find(
              (o) => o.planId === plan.id && o.year === year && o.month === month,
            );
            const effectiveCardId = override ? override.paymentMethodId : plan.paymentMethodId;
            if (effectiveCardId !== cardId) return false;
            return !state.installments.some(
              (i) => i.planId === plan.id && i.year === year && i.month === month,
            );
          })
          .map((plan) => ({
            id: crypto.randomUUID(),
            planId: plan.id,
            paymentMethodId: cardId,
            year,
            month,
            installmentNumber: 1,
            amount: resolveFixedAmountForMonth(
              plan,
              state.fixedValues.filter((v) => v.planId === plan.id),
              state.indexRates,
              year,
              month,
            ),
            isPaid: true,
          }))
      : [];

    setState((prev) => ({
      ...prev,
      installments: [
        ...prev.installments.map((i) =>
          i.year === year && i.month === month && getEffectiveCardId(i) === cardId
            ? { ...i, isPaid: markPaid }
            : i,
        ),
        ...missingFixedInsts,
      ],
    }));
    if (!isDemo && supabase) {
      if (affectedIds.length > 0) {
        supabase
          .from('expense_installments')
          .update({ is_paid: markPaid })
          .in('id', affectedIds)
          .then(() => {});
      }
      if (missingFixedInsts.length > 0) {
        supabase.auth.getUser().then(({ data }) => {
          const uid = data.user?.id;
          if (!uid || !supabase) return;
          supabase
            .from('expense_installments')
            .upsert(
              missingFixedInsts.map((inst) => ({
                id: inst.id,
                plan_id: inst.planId,
                user_id: uid,
                payment_method_id: inst.paymentMethodId,
                year: inst.year,
                month: inst.month,
                installment_number: inst.installmentNumber,
                amount: inst.amount,
                is_paid: true,
              })),
              { onConflict: 'plan_id,year,month,installment_number' },
            )
            .then(() => {});
        });
      }
    }
  };

  const handleCreateExpense = (input: {
    description: string;
    kind: ExpenseKind;
    paymentMethodId: string | null;
    spaceId: string | null;
    paymentDateId?: string | null;
    purchaseDate: string | null;
    amount: number;
    totalInstallments: number;
    startInstallment: number;
    indexType: IndexType;
    indexPeriodMonths: number | null;
  }) => {
    const planId = crypto.randomUUID();
    const targetCard = input.paymentMethodId
      ? state.cards.find((c) => c.id === input.paymentMethodId) ?? null
      : null;
    const billing = resolveBillingStartMonth(targetCard, input.purchaseDate, year, month);
    const startYear = billing.year;
    const startMonth = billing.month;

    const newPlan = {
      id: planId,
      paymentMethodId: input.paymentMethodId,
      spaceId: input.spaceId,
      paymentDateId: input.paymentDateId ?? null,
      description: input.description,
      category: 'General',
      purchaseDate: input.purchaseDate,
      kind: input.kind,
      installmentAmount: input.amount,
      totalInstallments: input.totalInstallments,
      startYear,
      startMonth,
      startInstallment: input.startInstallment,
      indexType: input.indexType,
      indexPeriodMonths: input.indexPeriodMonths,
    };
    const newInst = {
      id: crypto.randomUUID(),
      planId,
      paymentMethodId: input.paymentMethodId,
      year: startYear,
      month: startMonth,
      installmentNumber: input.startInstallment,
      amount: input.amount,
      isPaid: false,
    };
    setState((prev) => ({
      ...prev,
      plans: [...prev.plans, newPlan],
      installments: [...prev.installments, newInst],
      fixedValues:
        input.kind === 'fixed'
          ? [
              ...prev.fixedValues,
              {
                id: crypto.randomUUID(),
                planId,
                effectiveYear: startYear,
                effectiveMonth: startMonth,
                amount: input.amount,
                source: 'manual',
              },
            ]
          : prev.fixedValues,
    }));
    if (startYear !== year || startMonth !== month) {
      setSyncNotice(
        `"${input.description}" fue posterior al cierre y se asignó automáticamente a ${es.app.monthNames[startMonth - 1]} ${startYear}.`,
      );
    }
    if (!isDemo && supabase) {
      supabase.auth.getUser().then(async ({ data }) => {
        const uid = data.user?.id;
        if (!uid || !supabase) return;
        const { error } = await supabase.from('expense_plans').insert({
          id: planId,
          user_id: uid,
          payment_method_id: input.paymentMethodId,
          space_id: input.spaceId,
          payment_date_id: input.paymentDateId ?? null,
          description: input.description,
          category: 'General',
          purchase_date: input.purchaseDate,
          kind: input.kind,
          installment_amount: input.amount,
          total_installments: input.totalInstallments,
          start_year: startYear,
          start_month: startMonth,
          start_installment: input.startInstallment,
          is_recurring_fixed: input.kind === 'fixed',
          index_type: input.indexType,
          index_period_months: input.indexPeriodMonths,
        });
        if (error) {
          notifyDbError('crear gasto', error);
        } else {
          if (input.kind === 'fixed') {
            const { error: fvErr } = await supabase.from('fixed_expense_values').insert({
              plan_id: planId,
              user_id: uid,
              effective_year: startYear,
              effective_month: startMonth,
              amount: input.amount,
              source: 'manual',
            });
            if (fvErr) notifyDbError('monto fijo inicial', fvErr);
          }
          setReloadTick((t) => t + 1);
        }
      });
    }
  };

  const handleUpdateExpense = (input: {
    planId: string;
    installmentId: string;
    description: string;
    purchaseDate: string | null;
    amount: number;
    kind: ExpenseKind;
    indexType?: IndexType;
    indexPeriodMonths?: number | null;
  }) => {
    const existingPlan = state.plans.find((p) => p.id === input.planId);
    const isLaterFixedMonth =
      input.kind === 'fixed' &&
      existingPlan &&
      monthKey > getMonthKey(existingPlan.startYear, existingPlan.startMonth);

    if (isLaterFixedMonth && existingPlan) {
      const newPlanId = crypto.randomUUID();
      const nextIndexType = input.indexType ?? existingPlan.indexType;
      const nextIndexPeriod =
        nextIndexType === 'none'
          ? null
          : (input.indexPeriodMonths ?? existingPlan.indexPeriodMonths ?? 4);
      const newPlan = {
        id: newPlanId,
        paymentMethodId: existingPlan.paymentMethodId,
        spaceId: existingPlan.spaceId,
        description: input.description,
        category: existingPlan.category,
        purchaseDate: input.purchaseDate,
        kind: 'fixed' as const,
        installmentAmount: input.amount,
        totalInstallments: 1,
        startYear: year,
        startMonth: month,
        startInstallment: 1,
        endedAtKey: null,
        indexType: nextIndexType,
        indexPeriodMonths: nextIndexPeriod,
      };
      const newInst = {
        id: crypto.randomUUID(),
        planId: newPlanId,
        paymentMethodId: existingPlan.paymentMethodId,
        year,
        month,
        installmentNumber: 1,
        amount: input.amount,
        isPaid: false,
      };

      setState((prev) => ({
        ...prev,
        plans: [
          ...prev.plans.map((p) =>
            p.id === existingPlan.id ? { ...p, endedAtKey: monthKey } : p,
          ),
          newPlan,
        ],
        installments: [
          ...prev.installments.filter(
            (i) =>
              !(
                i.planId === existingPlan.id &&
                (i.year > year || (i.year === year && i.month >= month))
              ),
          ),
          newInst,
        ],
        fixedValues: [
          ...prev.fixedValues,
          {
            id: crypto.randomUUID(),
            planId: newPlanId,
            effectiveYear: year,
            effectiveMonth: month,
            amount: input.amount,
            source: 'manual' as const,
          },
        ],
      }));

      if (!isDemo && supabase) {
        supabase.auth.getUser().then(async ({ data }) => {
          const uid = data.user?.id;
          if (!uid || !supabase) return;
          await supabase
            .from('expense_plans')
            .update({ ended_at_key: monthKey })
            .eq('id', existingPlan.id);
          await supabase
            .from('expense_installments')
            .delete()
            .eq('plan_id', existingPlan.id)
            .or(`year.gt.${year},and(year.eq.${year},month.gte.${month})`);
          const { error } = await supabase.from('expense_plans').insert({
            id: newPlanId,
            user_id: uid,
            payment_method_id: existingPlan.paymentMethodId,
            space_id: existingPlan.spaceId,
            description: input.description,
            category: existingPlan.category,
            purchase_date: input.purchaseDate,
            kind: 'fixed',
            installment_amount: input.amount,
            total_installments: 1,
            start_year: year,
            start_month: month,
            start_installment: 1,
            is_recurring_fixed: true,
            index_type: nextIndexType,
            index_period_months: nextIndexPeriod,
          });
          if (!error) {
            await supabase.from('fixed_expense_values').insert({
              plan_id: newPlanId,
              user_id: uid,
              effective_year: year,
              effective_month: month,
              amount: input.amount,
              source: 'manual',
            });
            setReloadTick((t) => t + 1);
          }
        });
      }
      return;
    }

    const nextIndexType =
      input.kind === 'fixed' && input.indexType !== undefined
        ? input.indexType
        : existingPlan?.indexType ?? 'none';
    const nextIndexPeriod =
      input.kind === 'fixed'
        ? nextIndexType === 'none'
          ? null
          : (input.indexPeriodMonths ?? existingPlan?.indexPeriodMonths ?? 4)
        : existingPlan?.indexPeriodMonths ?? null;

    setState((prev) => ({
      ...prev,
      plans: prev.plans.map((p) =>
        p.id === input.planId
          ? {
              ...p,
              description: input.description,
              purchaseDate: input.purchaseDate,
              installmentAmount: input.amount,
              indexType: nextIndexType,
              indexPeriodMonths: nextIndexPeriod,
            }
          : p,
      ),
      installments: prev.installments.map((i) =>
        i.id === input.installmentId ? { ...i, amount: input.amount } : i,
      ),
      fixedValues:
        input.kind === 'fixed'
          ? [
              ...prev.fixedValues.filter(
                (v) =>
                  !(
                    v.planId === input.planId &&
                    v.effectiveYear === year &&
                    v.effectiveMonth === month
                  ),
              ),
              {
                id: crypto.randomUUID(),
                planId: input.planId,
                effectiveYear: year,
                effectiveMonth: month,
                amount: input.amount,
                source: 'manual' as const,
              },
            ]
          : prev.fixedValues,
    }));

    if (!isDemo && supabase) {
      supabase.auth.getUser().then(async ({ data }) => {
        const uid = data.user?.id;
        if (!uid || !supabase) return;
        await supabase
          .from('expense_plans')
          .update({
            description: input.description,
            purchase_date: input.purchaseDate,
            installment_amount: input.amount,
            ...(input.kind === 'fixed'
              ? { index_type: nextIndexType, index_period_months: nextIndexPeriod }
              : {}),
          })
          .eq('id', input.planId);
        if (!input.installmentId.startsWith('fixed:')) {
          await supabase
            .from('expense_installments')
            .update({ amount: input.amount })
            .eq('id', input.installmentId);
        }
        if (input.kind === 'fixed') {
          await supabase.from('fixed_expense_values').upsert(
            {
              plan_id: input.planId,
              user_id: uid,
              effective_year: year,
              effective_month: month,
              amount: input.amount,
              source: 'manual',
            },
            { onConflict: 'plan_id,effective_year,effective_month' },
          );
        }
      });
    }
  };

  const handleDeleteExpense = (planId: string) => {
    const target = state.plans.find((p) => p.id === planId);
    const isLaterFixedMonth =
      target?.kind === 'fixed' &&
      monthKey > getMonthKey(target.startYear, target.startMonth);

    if (isLaterFixedMonth) {
      setState((prev) => ({
        ...prev,
        plans: prev.plans.map((p) => (p.id === planId ? { ...p, endedAtKey: monthKey } : p)),
        installments: prev.installments.filter(
          (i) =>
            !(
              i.planId === planId &&
              (i.year > year || (i.year === year && i.month >= month))
            ),
        ),
      }));
      if (!isDemo && supabase) {
        supabase
          .from('expense_plans')
          .update({ ended_at_key: monthKey })
          .eq('id', planId)
          .then(() => {});
        supabase
          .from('expense_installments')
          .delete()
          .eq('plan_id', planId)
          .or(`year.gt.${year},and(year.eq.${year},month.gte.${month})`)
          .then(() => {});
      }
      return;
    }

    setState((prev) => ({
      ...prev,
      plans: prev.plans.filter((p) => p.id !== planId),
      installments: prev.installments.filter((i) => i.planId !== planId),
      fixedValues: prev.fixedValues.filter((v) => v.planId !== planId),
    }));
    if (!isDemo && supabase) {
      supabase.from('expense_plans').delete().eq('id', planId).then(() => {});
    }
  };

  const handleUpdateFixedValue = (planId: string, amount: number, source: 'manual' | 'indexed') => {
    const newId = crypto.randomUUID();
    setState((prev) => {
      const filtered = prev.fixedValues.filter(
        (v) => !(v.planId === planId && v.effectiveYear === year && v.effectiveMonth === month),
      );
      return {
        ...prev,
        fixedValues: [
          ...filtered,
          { id: newId, planId, effectiveYear: year, effectiveMonth: month, amount, source },
        ],
      };
    });
    if (!isDemo && supabase) {
      supabase.auth.getUser().then(({ data }) => {
        const uid = data.user?.id;
        if (!uid || !supabase) return;
        supabase
          .from('fixed_expense_values')
          .upsert(
            {
              id: newId,
              plan_id: planId,
              user_id: uid,
              effective_year: year,
              effective_month: month,
              amount,
              source,
            },
            { onConflict: 'plan_id,effective_year,effective_month' },
          )
          .then(({ error }) => {
            if (error) notifyDbError('monto fijo mensual', error);
          });
      });
    }
  };

  const handleSetFixedCardOverride = (planId: string, cardId: string | null) => {
    const newId = crypto.randomUUID();
    setState((prev) => {
      const filtered = prev.fixedCardOverrides.filter(
        (o) => !(o.planId === planId && o.year === year && o.month === month),
      );
      return {
        ...prev,
        fixedCardOverrides: [
          ...filtered,
          { id: newId, planId, year, month, paymentMethodId: cardId },
        ],
      };
    });
    if (!isDemo && supabase) {
      supabase.auth.getUser().then(({ data }) => {
        const uid = data.user?.id;
        if (!uid || !supabase) return;
        supabase
          .from('fixed_expense_card_overrides')
          .upsert(
            {
              id: newId,
              plan_id: planId,
              user_id: uid,
              year,
              month,
              payment_method_id: cardId,
            },
            { onConflict: 'plan_id,year,month' },
          )
          .then(({ error }) => {
            if (error) notifyDbError('tarjeta del gasto fijo', error);
          });
      });
    }
  };

  const handleSyncIndices = async () => {
    const fetched = await fetchArgentinaDatosIndices();
    if (fetched.length === 0) return es.payments.indicesError;
    setState((prev) => ({ ...prev, indexRates: fetched }));
    return `${es.payments.indicesSynced} (${fetched.length} registros)`;
  };

  const handleExportJson = async () => {
    let payload: unknown = state;
    if (!isDemo && supabase) {
      const { data } = await supabase.functions.invoke('export-user-data');
      if (data) payload = data;
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kuota-export-${year}-${month}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen md:h-screen md:overflow-hidden bg-[#0F1218] text-[#F1F5F9] flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside
        className={`w-full ${
          sidebarCollapsed ? 'md:w-16' : 'md:w-64'
        } md:h-full md:shrink-0 border-b md:border-b-0 md:border-r border-white/10 bg-[#131722] p-3 flex flex-col justify-between gap-4 transition-all duration-200`}
      >
        <div className="space-y-6">
          <div className={`flex items-center ${sidebarCollapsed ? 'flex-col gap-2' : 'justify-between gap-2'}`}>
            <button
              type="button"
              onClick={() => sidebarCollapsed && setSidebarCollapsed(false)}
              className="flex items-center gap-2"
              title={sidebarCollapsed ? 'Expandir menú' : 'Kuota'}
            >
              <KuotaLogo size={sidebarCollapsed ? 28 : 34} hueRotate={accent.logoHueRotate} />
              {!sidebarCollapsed && <span className="font-semibold text-white">{es.app.name}</span>}
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((v) => !v)}
              className="hidden md:inline-flex rounded-lg p-1.5 text-[#94A3B8] hover:bg-white/10 hover:text-white"
              title={sidebarCollapsed ? 'Expandir menú' : 'Colapsar menú'}
            >
              {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
          </div>

          <nav className="flex md:flex-col gap-1 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateToSection(item.id)}
                  title={item.label}
                  className={`flex items-center ${
                    sidebarCollapsed ? 'md:justify-center md:px-2' : 'gap-2.5 px-3'
                  } rounded-lg py-2 text-sm font-medium transition whitespace-nowrap ${
                    active ? 'text-white' : 'text-[#94A3B8] hover:bg-white/5 hover:text-white'
                  }`}
                  style={active ? { backgroundColor: accent.hex } : undefined}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </button>
              );
            })}
          </nav>
        </div>

        {/* User Avatar & Sign out */}
        <div
          className={`flex items-center ${
            sidebarCollapsed ? 'md:flex-col md:gap-2' : 'justify-between gap-2'
          } border-t border-white/10 pt-3`}
        >
          <button
            type="button"
            onClick={() => setProfileModalOpen(true)}
            title={state.profile.fullName || userEmail}
            className="flex items-center gap-2.5 text-left hover:opacity-85 min-w-0"
          >
            {state.profile.avatarUrl ? (
              <img src={state.profile.avatarUrl} alt="Avatar" className="h-8 w-8 rounded-full object-cover shrink-0" />
            ) : (
              <div
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                style={{ backgroundColor: accent.hex }}
              >
                {(state.profile.fullName || userEmail || 'K')[0].toUpperCase()}
              </div>
            )}
            {!sidebarCollapsed && (
              <div className="truncate">
                <p className="truncate text-xs font-medium text-white">
                  {state.profile.fullName || userEmail}
                </p>
                <p className="truncate text-[10px] text-[#64748B]">{es.profile.title}</p>
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-white/10 hover:text-white"
            title={es.app.signOut}
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-3 sm:p-6 overflow-y-auto">
        <div className="mx-auto max-w-7xl min-w-0 space-y-4">
          {/* Month / Year selector */}
          <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#171B24] px-4 py-2.5">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-white/10 hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-semibold text-white">
              {es.app.monthNames[month - 1]} {year}
              {isInitialLoading && (
                <span className="ml-2 text-xs font-normal text-[#94A3B8]">· Cargando...</span>
              )}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-white/10 hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {syncError && (
            <div className="flex items-center justify-between rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs text-rose-200">
              <span>{syncError}</span>
              <button
                type="button"
                onClick={() => setSyncError(null)}
                className="ml-3 rounded px-2 py-0.5 text-rose-300 hover:bg-rose-500/20"
              >
                Cerrar
              </button>
            </div>
          )}

          {syncNotice && (
            <div className="flex items-center justify-between rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-200">
              <span>{syncNotice}</span>
              <button
                type="button"
                onClick={() => setSyncNotice(null)}
                className="ml-3 rounded px-2 py-0.5 text-emerald-300 hover:bg-emerald-500/20"
              >
                OK
              </button>
            </div>
          )}

          {activeSection === 'dashboard' && (
            <DashboardView
              year={year}
              month={month}
              accent={accent}
              currency={state.profile.currency}
              currencyFormat={state.profile.currencyFormat}
              monthlyIncome={monthlyIncome}
              sharedIncome={state.sharedSpaceIncome}
              prevMonthQ2Income={prevMonthQ2Income}
              currentMonthQ1Income={currentMonthQ1Income}
              currentMonthQ2Income={currentMonthQ2Income}
              extrasAndSharedIncome={extrasAndSharedIncome}
              wave1ExtrasIncome={wave1ExtrasIncome}
              wave2ExtrasIncome={wave2ExtrasIncome}
              pendingSideJobsTotal={sideJobsMonthSummary.profileCurrency.pending}
              pendingWave1SideJobs={sideJobsMonthSummary.profileCurrency.pendingWave1}
              pendingWave2SideJobs={sideJobsMonthSummary.profileCurrency.pendingWave2}
              foreignSideJobsSummary={sideJobsMonthSummary.foreignCurrencies}
              computedPreviousRemainder={0}
              carryOverOverride={state.profile.carryOverByMonth[monthKey] ?? null}
              onSetCarryOverOverride={(val) => handleSetCarryOverForMonth(monthKey, val)}
              cardTotals={cardTotals}
              fixedNoCardTotal={fixedNoCardTotal}
              fixedNoCardPaid={fixedNoCardPaid}
              noCardItems={noCardItems}
              paymentDates={state.paymentDates}
              ownSalaryBreakdown={{
                name: state.profile.fullName || 'Tu sueldo',
                prevMonthQ2: ownPrevMonthQ2Income,
                currentMonthQ1: ownCurrentMonthQ1Income,
                currentMonthQ2: ownCurrentMonthQ2Income,
                extras: ownSideJobsTotal,
                extrasWave1: ownSideJobsWave1,
                extrasWave2: ownSideJobsWave2,
                extrasPending: sideJobsMonthSummary.profileCurrency.pending,
              }}
              sharedSalaryBreakdown={state.sharedSalaryBreakdown}
            />
          )}

          {activeSection === 'salary' && (
            <SalaryView
              year={year}
              month={month}
              accent={accent}
              currency={state.profile.currency}
              currencyFormat={state.profile.currencyFormat}
              payPeriod={state.profile.payPeriod}
              hourlyRate={state.profile.salaryEnabled ? state.profile.defaultHourlyRate : 0}
              defaultStartTime={state.profile.defaultStartTime}
              defaultEndTime={state.profile.defaultEndTime}
              includeHolidaysInAuto={state.profile.includeHolidaysInAuto}
              salaryEnabled={state.profile.salaryEnabled}
              onEnableSalary={() => handleUpdateProfile({ salaryEnabled: true })}
              onDisableSalary={() => {
                handleUpdateProfile({ salaryEnabled: false });
                const prev = stateRef.current;
                setState((cur) => ({
                  ...cur,
                  workEntriesByMonth: { ...cur.workEntriesByMonth, [monthKey]: [] },
                }));
                void persistSalaryMonthState(monthKey, {
                  entries: [],
                  periods: prev.salaryPeriodsByMonth[monthKey] ?? currentMonthSettlements,
                  holidays: prev.holidaysByMonth[monthKey] ?? currentMonthHolidays,
                  snapshot: prev.salaryHistory[monthKey] ?? null,
                });
              }}
              onChangePayPeriod={(p: PayPeriodType) => handleUpdateProfile({ payPeriod: p })}
              onChangeHourlyRate={(rate) => handleUpdateProfile({ defaultHourlyRate: rate })}
              onChangeDefaultTimes={(start, end) =>
                handleUpdateProfile({ defaultStartTime: start, defaultEndTime: end })
              }
              onChangeIncludeHolidays={(include) =>
                handleUpdateProfile({ includeHolidaysInAuto: include })
              }
              workEntries={currentMonthEntries}
              holidays={currentMonthHolidays}
              periodSettlements={currentMonthSettlements}
              salaryHistory={state.salaryHistory}
              onSetMonthWorkEntries={(entries) => {
                const prev = stateRef.current;
                setState((cur) => ({
                  ...cur,
                  workEntriesByMonth: { ...cur.workEntriesByMonth, [monthKey]: entries },
                }));
                void persistSalaryMonthState(monthKey, {
                  entries,
                  periods: prev.salaryPeriodsByMonth[monthKey] ?? currentMonthSettlements,
                  holidays: prev.holidaysByMonth[monthKey] ?? currentMonthHolidays,
                  snapshot: prev.salaryHistory[monthKey] ?? null,
                });
              }}
              onToggleHoliday={(day) => {
                const prev = stateRef.current;
                const existing = prev.holidaysByMonth[monthKey] ?? getDefaultArgentinaHolidays(month);
                const has = existing.includes(day);
                const nextHols = has ? existing.filter((d) => d !== day) : [...existing, day];
                setState((cur) => ({
                  ...cur,
                  holidaysByMonth: { ...cur.holidaysByMonth, [monthKey]: nextHols },
                }));
                void persistSalaryMonthState(monthKey, {
                  entries: prev.workEntriesByMonth[monthKey] ?? [],
                  periods: prev.salaryPeriodsByMonth[monthKey] ?? currentMonthSettlements,
                  holidays: nextHols,
                  snapshot: prev.salaryHistory[monthKey] ?? null,
                });
              }}
              onUpdatePeriodSettlement={(periodIndex, patch: Partial<SalaryPeriodSettlement>) => {
                const prev = stateRef.current;
                const list = prev.salaryPeriodsByMonth[monthKey] ?? currentMonthSettlements;
                const exists = list.some((s) => s.periodIndex === periodIndex);
                const nextList = exists
                  ? list.map((s) => (s.periodIndex === periodIndex ? { ...s, ...patch } : s))
                  : [
                      ...list,
                      {
                        periodIndex,
                        hourlyRate: prev.profile.defaultHourlyRate,
                        extrasAmount: 0,
                        invoiced: false,
                        invoicedAmount: null,
                        invoicedAt: null,
                        extrasCollected: false,
                        extrasCollectedAt: null,
                        ...patch,
                      },
                    ];
                setState((cur) => ({
                  ...cur,
                  salaryPeriodsByMonth: { ...cur.salaryPeriodsByMonth, [monthKey]: nextList },
                }));
                void persistSalaryMonthState(monthKey, {
                  entries: prev.workEntriesByMonth[monthKey] ?? [],
                  periods: nextList,
                  holidays: prev.holidaysByMonth[monthKey] ?? currentMonthHolidays,
                  snapshot: prev.salaryHistory[monthKey] ?? null,
                });
              }}
              onInvoicePeriod={async (periodIndex, finalAmount) => {
                const lockKey = `${monthKey}:${periodIndex}`;
                if (invoicingLockRef.current[lockKey]) return;
                invoicingLockRef.current[lockKey] = true;
                try {
                  // 1. Mark period invoiced and save immutable snapshot into salaryHistory
                  const nowIso = new Date().toISOString();
                  // 2. Prepare next month: check Monotributo update + pre-fill working days
                  const nextD = new Date(year, month, 1);
                  const ny = nextD.getFullYear();
                  const nm = nextD.getMonth() + 1;
                  const nextKey = getMonthKey(ny, nm);
                  const monoCats = await fetchMonotributoCategories();

                  const prev = stateRef.current;
                  const list = prev.salaryPeriodsByMonth[monthKey] ?? currentMonthSettlements;
                  const nextList = list.map((s) =>
                    s.periodIndex === periodIndex
                      ? { ...s, invoiced: !s.invoiced, invoicedAmount: finalAmount, invoicedAt: nowIso }
                      : s,
                  );

                  const totalHours = (prev.workEntriesByMonth[monthKey] ?? []).reduce(
                    (acc, w) => acc + w.hours,
                    0,
                  );
                  const totalInvoiced = nextList.reduce(
                    (acc, s) => acc + (s.invoiced ? (s.invoicedAmount ?? 0) : 0),
                    0,
                  );
                  const totalExtrasCollected = nextList.reduce(
                    (acc, s) => acc + (s.extrasCollected ? s.extrasAmount : 0),
                    0,
                  );

                  // Update Monotributo item if found in community JSON
                  let updatedIncomeItems = prev.incomeItems;
                  if (monoCats.length > 0) {
                    updatedIncomeItems = prev.incomeItems.map((ii) => {
                      const match = ii.name.match(/monotributo\s+cat\.?\s*([a-k])/i);
                      if (!match) return ii;
                      const found = monoCats.find(
                        (c) => c.categoria.toUpperCase() === match[1].toUpperCase(),
                      );
                      return found && found.total > 0 ? { ...ii, value: found.total } : ii;
                    });
                  }

                  const hasNextMonthEntries = (prev.workEntriesByMonth[nextKey]?.length ?? 0) > 0;
                  const hasNextMonthPeriods = (prev.salaryPeriodsByMonth[nextKey]?.length ?? 0) > 0;
                  const shouldSeedNextMonth = !hasNextMonthEntries && !hasNextMonthPeriods;

                  // Pre-populate next month working days (excluding holidays) only if not already populated
                  const nextHols = prev.holidaysByMonth[nextKey] ?? getDefaultArgentinaHolidays(nm);
                  const hrs =
                    calculateHoursFromTimes(
                      prev.profile.defaultStartTime,
                      prev.profile.defaultEndTime,
                    ) || 10;
                  const nextWork = hasNextMonthEntries
                    ? prev.workEntriesByMonth[nextKey]
                    : getWorkingDaysInMonth(
                        ny,
                        nm,
                        prev.profile.includeHolidaysInAuto ? [] : nextHols,
                      ).map((d) => ({
                        id: `w-${nextKey}-${d}`,
                        day: d,
                        inTime: prev.profile.defaultStartTime,
                        outTime: prev.profile.defaultEndTime,
                        hours: hrs,
                        notes: '',
                      }));

                  const nextPeriods = hasNextMonthPeriods
                    ? prev.salaryPeriodsByMonth[nextKey]
                    : [
                        {
                          periodIndex: 1,
                          hourlyRate: prev.profile.defaultHourlyRate,
                          extrasAmount: 0,
                          invoiced: false,
                          invoicedAmount: null,
                          invoicedAt: null,
                          extrasCollected: false,
                          extrasCollectedAt: null,
                        },
                        {
                          periodIndex: 2,
                          hourlyRate: prev.profile.defaultHourlyRate,
                          extrasAmount: 0,
                          invoiced: false,
                          invoicedAmount: null,
                          invoicedAt: null,
                          extrasCollected: false,
                          extrasCollectedAt: null,
                        },
                      ];

                  const nextSnapshot = {
                    monthKey,
                    payPeriod: prev.profile.payPeriod,
                    periods: nextList,
                    totalHours,
                    totalInvoiced,
                    totalExtrasCollected,
                    closedAt: nowIso,
                  };

                  setState((cur) => ({
                    ...cur,
                    incomeItems: updatedIncomeItems,
                    salaryPeriodsByMonth: {
                      ...cur.salaryPeriodsByMonth,
                      [monthKey]: nextList,
                      [nextKey]: nextPeriods,
                    },
                    holidaysByMonth: { ...cur.holidaysByMonth, [nextKey]: nextHols },
                    workEntriesByMonth: { ...cur.workEntriesByMonth, [nextKey]: nextWork },
                    salaryHistory: {
                      ...cur.salaryHistory,
                      [monthKey]: nextSnapshot,
                    },
                  }));

                  await persistSalaryMonthState(monthKey, {
                    entries: prev.workEntriesByMonth[monthKey] ?? [],
                    periods: nextList,
                    holidays: prev.holidaysByMonth[monthKey] ?? currentMonthHolidays,
                    snapshot: nextSnapshot,
                  });
                  if (shouldSeedNextMonth) {
                    await persistSalaryMonthState(nextKey, {
                      entries: nextWork,
                      periods: nextPeriods,
                      holidays: nextHols,
                      snapshot: prev.salaryHistory[nextKey] ?? null,
                    });
                  }
                } finally {
                  invoicingLockRef.current[lockKey] = false;
                }
              }}
              onNavigateMonth={(ny, nm) => {
                setYear(ny);
                setMonth(nm);
              }}
              incomeItems={state.incomeItems}
              onAddIncomeItem={(item) => {
                const newId = crypto.randomUUID();
                setState((prev) => ({
                  ...prev,
                  incomeItems: [...prev.incomeItems, { ...item, id: newId }],
                }));
                if (!isDemo && supabase) {
                  supabase.auth.getUser().then(async ({ data }) => {
                    const uid = data.user?.id;
                    if (!uid || !supabase) return;
                    await supabase
                      .from('profiles')
                      .upsert({ id: uid }, { onConflict: 'id', ignoreDuplicates: true });
                    await supabase.from('income_items').insert({
                      id: newId,
                      user_id: uid,
                      name: item.name,
                      mode: item.mode,
                      value: item.value,
                      is_default: item.isDefault,
                      quincena: item.quincena,
                      effective_year: item.effectiveYear ?? year,
                      effective_month: item.effectiveMonth ?? month,
                      ended_at_key: item.endedAtKey ?? null,
                    });
                  });
                }
              }}
              onDeleteIncomeItem={(id) => {
                const prev = stateRef.current;
                const target = prev.incomeItems.find((i) => i.id === id);
                if (!target) return;
                const startedThisMonth =
                  target.effectiveYear === year && target.effectiveMonth === month;
                const isClosed = Boolean(prev.salaryHistory[monthKey]);
                if (startedThisMonth && !isClosed) {
                  setState((cur) => ({
                    ...cur,
                    incomeItems: cur.incomeItems.filter((i) => i.id !== id),
                  }));
                  if (!isDemo && supabase) {
                    supabase
                      .from('income_items')
                      .delete()
                      .eq('id', id)
                      .then(({ error }) => {
                        if (error) notifyDbError('eliminar ítem de ingreso', error);
                      });
                  }
                  return;
                }
                setState((cur) => ({
                  ...cur,
                  incomeItems: cur.incomeItems.map((i) =>
                    i.id === id ? { ...i, endedAtKey: monthKey } : i,
                  ),
                }));
                if (!isDemo && supabase) {
                  supabase
                    .from('income_items')
                    .update({ ended_at_key: monthKey })
                    .eq('id', id)
                    .then(({ error }) => {
                      if (error) notifyDbError('finalizar ítem de ingreso', error);
                    });
                }
              }}
              sideJobs={state.sideJobs}
              sideJobEntries={state.sideJobEntries}
              onCreateSideJob={(job) => {
                const newJob: SideJobRecord = { ...job, id: crypto.randomUUID() };
                setState((cur) => ({
                  ...cur,
                  sideJobs: [...cur.sideJobs, newJob],
                }));
                if (!isDemo && supabase) {
                  const client = supabase;
                  client.auth.getUser().then(({ data, error }) => {
                    if (error) {
                      notifyDbError('crear trabajo aparte', error);
                      return;
                    }
                    const uid = data.user?.id;
                    if (!uid) return;
                    client
                      .from('side_jobs')
                      .insert({
                        id: newJob.id,
                        user_id: uid,
                        name: newJob.name,
                        client: newJob.client,
                        rate_type: newJob.rateType,
                        default_rate: newJob.defaultRate,
                        pay_frequency: newJob.payFrequency,
                        pay_day_1: newJob.payDay1,
                        pay_day_2: newJob.payDay2,
                        pay_weekday: newJob.payWeekday,
                        pay_in_arrears: newJob.payInArrears,
                        currency: newJob.currency,
                        is_active: newJob.isActive,
                      })
                      .then(({ error: insertErr }) => {
                        if (insertErr) {
                          setState((cur) => ({
                            ...cur,
                            sideJobs: cur.sideJobs.filter((sj) => sj.id !== newJob.id),
                          }));
                          notifyDbError('crear trabajo aparte', insertErr);
                        }
                      });
                  });
                }
              }}
              onUpdateSideJob={(updatedJob) => {
                const previousJob = stateRef.current.sideJobs.find(
                  (sj) => sj.id === updatedJob.id,
                );
                setState((cur) => ({
                  ...cur,
                  sideJobs: cur.sideJobs.map((sj) =>
                    sj.id === updatedJob.id ? updatedJob : sj,
                  ),
                }));
                if (!isDemo && supabase) {
                  supabase
                    .from('side_jobs')
                    .update({
                      name: updatedJob.name,
                      client: updatedJob.client,
                      rate_type: updatedJob.rateType,
                      default_rate: updatedJob.defaultRate,
                      pay_frequency: updatedJob.payFrequency,
                      pay_day_1: updatedJob.payDay1,
                      pay_day_2: updatedJob.payDay2,
                      pay_weekday: updatedJob.payWeekday,
                      pay_in_arrears: updatedJob.payInArrears,
                      currency: updatedJob.currency,
                      is_active: updatedJob.isActive,
                    })
                    .eq('id', updatedJob.id)
                    .then(({ error }) => {
                      if (error) {
                        if (previousJob) {
                          setState((cur) => ({
                            ...cur,
                            sideJobs: cur.sideJobs.map((sj) =>
                              sj.id === previousJob.id ? previousJob : sj,
                            ),
                          }));
                        }
                        notifyDbError('actualizar trabajo aparte', error);
                      }
                    });
                }
              }}
              onAddSideJobEntry={(entry) => {
                const defaultEntryDate = `${monthKey}-01`;

                if (isDemo || !supabase) {
                  let resolvedSideJobId = resolveSideJobId(
                    stateRef.current.sideJobs,
                    entry.sideJobId,
                  );
                  let createdDefaultParent: SideJobRecord | null = null;
                  if (!resolvedSideJobId) {
                    resolvedSideJobId = crypto.randomUUID();
                    createdDefaultParent = createDefaultSideJobRecord(resolvedSideJobId);
                    stateRef.current = {
                      ...stateRef.current,
                      sideJobs: [...stateRef.current.sideJobs, createdDefaultParent],
                    };
                  }
                  const entryDate = entry.entryDate || defaultEntryDate;
                  const parentJob =
                    stateRef.current.sideJobs.find((sj) => sj.id === resolvedSideJobId) ??
                    createdDefaultParent ??
                    undefined;
                  const expectedPayDate =
                    entry.expectedPayDate || computeExpectedPayDate(entryDate, parentJob);
                  const newEntry: SideJobEntryRecord = {
                    ...entry,
                    id: crypto.randomUUID(),
                    sideJobId: resolvedSideJobId,
                    entryDate,
                    expectedPayDate,
                  };
                  setState((cur) => ({
                    ...cur,
                    sideJobs:
                      createdDefaultParent &&
                      !cur.sideJobs.some((sj) => sj.id === createdDefaultParent.id)
                        ? [...cur.sideJobs, createdDefaultParent]
                        : cur.sideJobs,
                    sideJobEntries: [...cur.sideJobEntries, newEntry],
                  }));
                  return;
                }

                const client = supabase;
                const resolveAuthenticatedUserId = async (): Promise<string> => {
                  if (currentUserId && currentUserId !== 'me') return currentUserId;
                  const { data, error } = await client.auth.getUser();
                  if (error) throw error;
                  const uid = data.user?.id ?? '';
                  if (!uid) throw new Error('No authenticated user session.');
                  setCurrentUserId(uid);
                  return uid;
                };

                void submitSideJobEntry({
                  entry,
                  defaultEntryDate,
                  sideJobs: stateRef.current.sideJobs,
                  inFlightRef: pendingDefaultSideJobRef,
                  onOptimisticAdd: (optimisticEntry) => {
                    setState((cur) => ({
                      ...cur,
                      sideJobEntries: [...cur.sideJobEntries, optimisticEntry],
                    }));
                  },
                  onRollback: (entryId) => {
                    setState((cur) => ({
                      ...cur,
                      sideJobEntries: cur.sideJobEntries.filter((item) => item.id !== entryId),
                    }));
                  },
                  createDefaultParent: async (record) => {
                    try {
                      const uid = await resolveAuthenticatedUserId();
                      const { error: sjErr } = await client.from('side_jobs').insert({
                        id: record.id,
                        user_id: uid,
                        name: record.name,
                        client: record.client,
                        rate_type: record.rateType,
                        default_rate: record.defaultRate,
                        pay_frequency: record.payFrequency,
                        pay_day_1: record.payDay1,
                        pay_day_2: record.payDay2,
                        pay_weekday: record.payWeekday,
                        pay_in_arrears: record.payInArrears,
                        currency: record.currency,
                        is_active: record.isActive,
                      });
                      if (sjErr) throw sjErr;
                    } catch (err) {
                      notifyDbError('crear categoría trabajo aparte', err);
                      throw err;
                    }
                  },
                  onDefaultParentCreated: (record) => {
                    if (!stateRef.current.sideJobs.some((sj) => sj.id === record.id)) {
                      stateRef.current = {
                        ...stateRef.current,
                        sideJobs: [...stateRef.current.sideJobs, record],
                      };
                    }
                    setState((cur) =>
                      cur.sideJobs.some((sj) => sj.id === record.id)
                        ? cur
                        : { ...cur, sideJobs: [...cur.sideJobs, record] },
                    );
                  },
                  insertEntry: async (persistedEntry) => {
                    const uid = await resolveAuthenticatedUserId();
                    const { error } = await client.from('side_job_entries').insert({
                      id: persistedEntry.id,
                      side_job_id: persistedEntry.sideJobId,
                      user_id: uid,
                      entry_date: persistedEntry.entryDate,
                      expected_pay_date: persistedEntry.expectedPayDate,
                      hours: persistedEntry.hours,
                      amount: persistedEntry.amount,
                      notes: persistedEntry.notes,
                      description: persistedEntry.description,
                      currency: persistedEntry.currency,
                      collected: persistedEntry.collected,
                      collected_at: persistedEntry.collectedAt,
                    });
                    if (error) throw error;
                  },
                  onEntryError: (err) => {
                    notifyDbError('guardar trabajo aparte', err);
                  },
                });
              }}
              onUpdateSideJobEntry={(updatedEntry) => {
                const previousEntry = stateRef.current.sideJobEntries.find(
                  (e) => e.id === updatedEntry.id,
                );
                setState((cur) => ({
                  ...cur,
                  sideJobEntries: cur.sideJobEntries.map((e) =>
                    e.id === updatedEntry.id ? updatedEntry : e,
                  ),
                }));
                if (!isDemo && supabase) {
                  supabase
                    .from('side_job_entries')
                    .update({
                      side_job_id: updatedEntry.sideJobId,
                      description: updatedEntry.description,
                      hours: updatedEntry.hours,
                      amount: updatedEntry.amount,
                      currency: updatedEntry.currency,
                      entry_date: updatedEntry.entryDate,
                      expected_pay_date: updatedEntry.expectedPayDate,
                      notes: updatedEntry.notes,
                      collected: updatedEntry.collected,
                      collected_at: updatedEntry.collectedAt,
                    })
                    .eq('id', updatedEntry.id)
                    .then(({ error }) => {
                      if (error) {
                        if (previousEntry) {
                          setState((cur) => ({
                            ...cur,
                            sideJobEntries: cur.sideJobEntries.map((e) =>
                              e.id === previousEntry.id ? previousEntry : e,
                            ),
                          }));
                        }
                        notifyDbError('editar trabajo aparte', error);
                      }
                    });
                }
              }}
              onToggleSideJobCollected={(id) => {
                const target = stateRef.current.sideJobEntries.find((e) => e.id === id);
                if (!target) return;
                const nextCollected = !target.collected;
                const nextCollectedAt = nextCollected ? new Date().toISOString() : null;
                setState((cur) => ({
                  ...cur,
                  sideJobEntries: cur.sideJobEntries.map((e) =>
                    e.id === id
                      ? { ...e, collected: nextCollected, collectedAt: nextCollectedAt }
                      : e,
                  ),
                }));
                if (!isDemo && supabase) {
                  supabase
                    .from('side_job_entries')
                    .update({ collected: nextCollected, collected_at: nextCollectedAt })
                    .eq('id', id)
                    .then(({ error }) => {
                      if (error) notifyDbError('actualizar cobro trabajo aparte', error);
                    });
                }
              }}
              onDeleteSideJobEntry={(id) => {
                setState((cur) => ({
                  ...cur,
                  sideJobEntries: cur.sideJobEntries.filter((e) => e.id !== id),
                }));
                if (!isDemo && supabase) {
                  supabase
                    .from('side_job_entries')
                    .delete()
                    .eq('id', id)
                    .then(({ error }) => {
                      if (error) notifyDbError('eliminar trabajo aparte', error);
                    });
                }
              }}
            />
          )}

          {activeSection === 'payments' && (
            <PaymentsView
              year={year}
              month={month}
              accent={accent}
              currency={state.profile.currency}
              currencyFormat={state.profile.currencyFormat}
              spaces={state.spaces}
              cards={state.cards}
              paymentDates={state.paymentDates.filter((pd) => pd.isOwn !== false)}
              plans={state.plans}
              installments={state.installments}
              fixedValues={state.fixedValues}
              fixedCardOverrides={state.fixedCardOverrides}
              indexRates={state.indexRates}
              onToggleInstallmentPaid={handleToggleInstallmentPaid}
              onToggleCardPaid={handleToggleCardPaid}
              onCreateExpense={handleCreateExpense}
              onUpdateExpense={handleUpdateExpense}
              onDeleteExpense={handleDeleteExpense}
              onUpdateFixedValue={handleUpdateFixedValue}
              onSetFixedCardOverride={handleSetFixedCardOverride}
              onSetPlanPaymentDate={(planId, paymentDateId) => {
                setState((prev) => ({
                  ...prev,
                  plans: prev.plans.map((p) =>
                    p.id === planId ? { ...p, paymentDateId } : p,
                  ),
                }));
                if (!isDemo && supabase) {
                  supabase
                    .from('expense_plans')
                    .update({ payment_date_id: paymentDateId })
                    .eq('id', planId)
                    .then(() => {});
                }
              }}
              onSyncIndices={handleSyncIndices}
            />
          )}

          {activeSection === 'cards' && (
            <CardsView
              year={year}
              month={month}
              isDemo={isDemo}
              accent={accent}
              onCardsChanged={() => setReloadTick((t) => t + 1)}
            />
          )}

          {activeSection === 'family' && (
            <FamilySpacesView
              currentUserId={currentUserId}
              userEmail={userEmail}
              accent={accent}
              spaces={state.spaces}
              cards={state.cards}
              members={state.householdMembers}
              onCreateSpace={(name) => {
                const newId = crypto.randomUUID();
                const creatorId = currentUserId || 'me';
                setState((prev) => ({
                  ...prev,
                  spaces: [
                    ...prev.spaces,
                    { id: newId, name, spaceType: 'family', ownerId: creatorId, householdId: null },
                  ],
                }));
                if (!isDemo && supabase) {
                  supabase.auth.getUser().then(async ({ data }) => {
                    const uid = data.user?.id;
                    if (!uid || !supabase) return;
                    await supabase.from('payment_spaces').insert({
                      id: newId,
                      name,
                      space_type: 'family',
                      owner_id: uid,
                    });
                  });
                }
              }}
              onDeleteSpace={(spaceId) => {
                setState((prev) => ({
                  ...prev,
                  spaces: prev.spaces.filter((s) => s.id !== spaceId),
                  cards: prev.cards.map((c) => (c.spaceId === spaceId ? { ...c, spaceId: null } : c)),
                  householdMembers: prev.householdMembers.filter((m) => m.spaceId !== spaceId),
                }));
                if (!isDemo && supabase) {
                  supabase.from('payment_spaces').delete().eq('id', spaceId).then(() => {});
                }
              }}
              onAssignCardSpace={(cardId, spaceId) => {
                const targetCard = state.cards.find((c) => c.id === cardId);
                if (
                  targetCard &&
                  targetCard.userId &&
                  targetCard.userId !== currentUserId &&
                  spaceId === null
                ) {
                  return;
                }
                setState((prev) => ({
                  ...prev,
                  cards: prev.cards.map((c) => (c.id === cardId ? { ...c, spaceId } : c)),
                }));
                if (!isDemo && supabase) {
                  supabase.from('payment_methods').update({ space_id: spaceId }).eq('id', cardId).then(() => {});
                }
              }}
              onInviteMember={(spaceId, email) => {
                const inviteId = crypto.randomUUID();
                const inviterName = state.profile.fullName || userEmail;
                const spaceName = state.spaces.find((s) => s.id === spaceId)?.name ?? 'Compartido';
                setState((prev) => ({
                  ...prev,
                  householdMembers: [
                    ...prev.householdMembers,
                    {
                      id: inviteId,
                      householdId: spaceId,
                      spaceId,
                      email,
                      role: 'editor',
                      status: 'pending',
                      inviterName,
                      inviterEmail: userEmail,
                    },
                  ],
                }));
                if (!isDemo && supabase) {
                  supabase.auth.getUser().then(async ({ data }) => {
                    const uid = data.user?.id;
                    if (!uid || !supabase) return;
                    await supabase.from('space_invites').insert({
                      id: inviteId,
                      space_id: spaceId,
                      inviter_id: uid,
                      inviter_name: inviterName,
                      inviter_email: userEmail,
                      invited_email: email,
                      role: 'editor',
                      status: 'pending',
                    });
                    await supabase.functions.invoke('invite-space-member', {
                      body: {
                        invitedEmail: email,
                        spaceName,
                        inviterName,
                        redirectTo: `${window.location.origin}/register`,
                      },
                    });
                  });
                }
              }}
              onRemoveMember={(memberId) => {
                setState((prev) => ({
                  ...prev,
                  householdMembers: prev.householdMembers.filter((m) => m.id !== memberId),
                }));
                if (!isDemo && supabase) {
                  supabase.from('space_invites').delete().eq('id', memberId).then(() => {});
                }
              }}
              onRespondInvite={(inviteId, accept) => {
                setState((prev) => ({
                  ...prev,
                  householdMembers: accept
                    ? prev.householdMembers.map((m) =>
                        m.id === inviteId ? { ...m, status: 'active' } : m,
                      )
                    : prev.householdMembers.filter((m) => m.id !== inviteId),
                }));
                if (!isDemo && supabase) {
                  supabase
                    .from('space_invites')
                    .update({ status: accept ? 'accepted' : 'declined' })
                    .eq('id', inviteId)
                    .then(() => {
                      setReloadTick((t) => t + 1);
                    });
                }
              }}
            />
          )}

          {activeSection === 'analytics' && (
            <AnalyticsView
              year={year}
              month={month}
              currency={state.profile.currency}
              currencyFormat={state.profile.currencyFormat}
              hourlyRate={state.profile.salaryEnabled ? state.profile.defaultHourlyRate : 0}
              defaultStartTime={state.profile.defaultStartTime}
              defaultEndTime={state.profile.defaultEndTime}
              incomeItems={state.incomeItems}
              cards={state.cards}
              plans={state.plans}
              installments={state.installments}
              fixedValues={state.fixedValues}
              indexRates={state.indexRates}
              spaces={state.spaces}
              sideJobEntries={state.sideJobEntries}
              sharedMonthlyIncomeByMonth={state.sharedMonthlyIncomeByMonth}
              sharedBaselineIncome={state.sharedSpaceIncome}
            />
          )}

          {activeSection === 'settings' && (
            <SettingsView
              year={year}
              month={month}
              isDemo={isDemo}
              accentId={accentId}
              accent={accent}
              onChangeAccent={onChangeAccent}
              profile={state.profile}
              onUpdateProfile={handleUpdateProfile}
              cards={state.cards}
              paymentDates={state.paymentDates.filter((pd) => pd.isOwn !== false)}
              onAddPayDate={(day) => {
                const newId = crypto.randomUUID();
                const label = `Cobro ${day}`;
                setState((prev) => ({
                  ...prev,
                  paymentDates: [...prev.paymentDates, { id: newId, dayOfMonth: day, label, cardIds: [] }],
                }));
                if (!isDemo && supabase) {
                  supabase.auth.getUser().then(async ({ data }) => {
                    const uid = data.user?.id;
                    if (!uid || !supabase) return;
                    await supabase.from('payment_dates').insert({
                      id: newId,
                      user_id: uid,
                      day_of_month: day,
                      label,
                      sort_order: day,
                    });
                  });
                }
              }}
              onDeletePayDate={(id) => {
                setState((prev) => ({
                  ...prev,
                  paymentDates: prev.paymentDates.filter((p) => p.id !== id),
                }));
                if (!isDemo && supabase) {
                  supabase.from('payment_dates').delete().eq('id', id).then(() => {});
                }
              }}
              onToggleCardInPayDate={(payDateId, cardId) => {
                const current = state.paymentDates.find((pd) => pd.id === payDateId);
                const already = current?.cardIds.includes(cardId) ?? false;
                setState((prev) => ({
                  ...prev,
                  paymentDates: prev.paymentDates.map((pd) =>
                    pd.id === payDateId
                      ? {
                          ...pd,
                          cardIds: already
                            ? pd.cardIds.filter((id) => id !== cardId)
                            : [...pd.cardIds, cardId],
                        }
                      : pd,
                  ),
                }));
                if (!isDemo && supabase) {
                  supabase.auth.getUser().then(async ({ data }) => {
                    const uid = data.user?.id;
                    if (!uid || !supabase) return;
                    if (already) {
                      await supabase
                        .from('payment_date_cards')
                        .delete()
                        .eq('payment_date_id', payDateId)
                        .eq('payment_method_id', cardId);
                    } else {
                      await supabase.from('payment_date_cards').insert({
                        payment_date_id: payDateId,
                        payment_method_id: cardId,
                        user_id: uid,
                      });
                    }
                  });
                }
              }}
              onExportJson={handleExportJson}
              onImportJson={(imported) =>
                setState((prev) => ({
                  ...prev,
                  ...imported,
                  profile: imported.profile ? { ...prev.profile, ...imported.profile } : prev.profile,
                }))
              }
            />
          )}
        </div>
      </main>

      <ProfileModal
        isOpen={profileModalOpen}
        isDemo={isDemo}
        userEmail={userEmail}
        fullName={state.profile.fullName}
        avatarUrl={state.profile.avatarUrl}
        accent={accent}
        onClose={() => setProfileModalOpen(false)}
        onUpdateProfile={handleUpdateProfile}
      />
    </div>
  );
}
