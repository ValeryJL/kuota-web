import { getPeriodIndexForDay, type PayPeriodType } from './calculations';
import type { SideJobEntryRecord, SideJobPayFrequency, SideJobRecord } from './kuotaStore';

export type NewSideJobEntryInput = Omit<
  SideJobEntryRecord,
  'id' | 'sideJobId' | 'expectedPayDate'
> & {
  sideJobId?: string;
  expectedPayDate?: string | null;
};

export const DEFAULT_SIDE_JOB_NAME = 'Trabajos aparte';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function createDefaultSideJobRecord(id: string): SideJobRecord {
  return {
    id,
    name: DEFAULT_SIDE_JOB_NAME,
    client: '',
    rateType: 'fixed',
    defaultRate: 0,
    payFrequency: 'per_entry',
    payDay1: null,
    payDay2: null,
    payWeekday: null,
    payInArrears: true,
    currency: 'ARS',
    isActive: true,
  };
}

function parseIsoDate(iso: string): { year: number; month: number; day: number } | null {
  const match = ISO_DATE_PATTERN.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const maxDay = getDaysInMonth(year, month);
  if (day > maxDay) return null;
  return { year, month, day };
}

function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function clampDay(year: number, month: number, day: number): number {
  const maxDay = getDaysInMonth(year, month);
  return Math.min(Math.max(1, Math.trunc(day)), maxDay);
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getNextYearMonth(year: number, month: number): { year: number; month: number } {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

/**
 * Computes the expected pay date (`YYYY-MM-DD`) for a side-job entry given its
 * `entryDate` and the parent job's pay schedule configuration:
 * - `biweekly` (defaults: payDay1=1, payDay2=16): days 1..15 of month M -> payDay2 of M (Wave 2);
 *   days 16..end of M -> payDay1 of M+1 (Wave 1). Clamped to month length.
 * - `weekly`: next date on or after `entryDate` matching `payWeekday` (0=Sunday..6=Saturday).
 * - `monthly`: `payDay1` (default 1) of M+1 when `payInArrears` is true, else month M. Clamped.
 * - `per_entry` (or missing job): defaults to `entryDate`.
 */
export function computeExpectedPayDate(
  entryDate: string,
  job?: Partial<
    Pick<
      SideJobRecord,
      'payFrequency' | 'payDay1' | 'payDay2' | 'payWeekday' | 'payInArrears'
    >
  > | null,
): string {
  const parsed = parseIsoDate(entryDate);
  if (!parsed) return entryDate;

  const frequency: SideJobPayFrequency = job?.payFrequency ?? 'per_entry';
  if (frequency === 'per_entry') {
    return entryDate;
  }

  const { year, month, day } = parsed;

  if (frequency === 'biweekly') {
    const payDay1 = job?.payDay1 ?? 1;
    const payDay2 = job?.payDay2 ?? 16;
    if (day <= 15) {
      return formatIsoDate(year, month, clampDay(year, month, payDay2));
    }
    const next = getNextYearMonth(year, month);
    return formatIsoDate(next.year, next.month, clampDay(next.year, next.month, payDay1));
  }

  if (frequency === 'weekly') {
    const targetWeekday =
      job?.payWeekday !== null &&
      job?.payWeekday !== undefined &&
      job.payWeekday >= 0 &&
      job.payWeekday <= 6
        ? Math.trunc(job.payWeekday)
        : 5; // Default to Friday if unset
    const currentDate = new Date(year, month - 1, day);
    const currentWeekday = currentDate.getDay(); // 0=Sunday..6=Saturday
    const delta = (targetWeekday - currentWeekday + 7) % 7;
    const payDate = new Date(year, month - 1, day + delta);
    return formatIsoDate(payDate.getFullYear(), payDate.getMonth() + 1, payDate.getDate());
  }

  if (frequency === 'monthly') {
    const payDay1 = job?.payDay1 ?? 1;
    const inArrears = job?.payInArrears ?? true;
    const target = inArrears ? getNextYearMonth(year, month) : { year, month };
    return formatIsoDate(
      target.year,
      target.month,
      clampDay(target.year, target.month, payDay1),
    );
  }

  return entryDate;
}

/**
 * Returns the effective pay date for a side-job entry (`expectedPayDate` falling back to `entryDate`).
 * Never uses `collectedAt`, so marking an entry collected late does not shift its month or wave.
 */
export function getEffectiveSideJobPayDate(
  entry: Pick<SideJobEntryRecord, 'expectedPayDate' | 'entryDate'>,
): string {
  return entry.expectedPayDate || entry.entryDate || '';
}

/**
 * Returns the effective work date for a side-job entry (`entryDate` falling back to `expectedPayDate`).
 */
export function getEffectiveSideJobWorkDate(
  entry: Pick<SideJobEntryRecord, 'entryDate' | 'expectedPayDate'>,
): string {
  return entry.entryDate || entry.expectedPayDate || '';
}

/**
 * Returns true if the side-job entry's effective pay date (`expectedPayDate || entryDate`)
 * falls in the target `YYYY-MM` month.
 */
export function isSideJobEntryInPayMonth(
  entry: Pick<SideJobEntryRecord, 'expectedPayDate' | 'entryDate'>,
  targetMonthKey: string,
): boolean {
  const ref = getEffectiveSideJobPayDate(entry).slice(0, 7);
  if (!ref) return false;
  return ref === targetMonthKey;
}

/**
 * Returns true if the side-job entry's work date (`entryDate || expectedPayDate`)
 * falls in the target `YYYY-MM` month. Used in `/sueldo` so late-month entries paid on the
 * 1st of the following month remain grouped under the month they were worked.
 */
export function isSideJobEntryInWorkMonth(
  entry: Pick<SideJobEntryRecord, 'entryDate' | 'expectedPayDate'>,
  targetMonthKey: string,
): boolean {
  const ref = getEffectiveSideJobWorkDate(entry).slice(0, 7);
  if (!ref) return false;
  return ref === targetMonthKey;
}

/**
 * Maps a side-job entry to its 1-based salary period index within its work month:
 * - `monthly`: always 1.
 * - `weekly`: `getPeriodIndexForDay(workDay, 'weekly')`.
 * - `biweekly`: if `expectedPayDate` falls in the same month as `entryDate` with day <= 15
 *   (e.g. paid on the 1st of that month), maps to Period 1 (1ª Quincena); otherwise falls back
 *   to `getPeriodIndexForDay(workDay, 'biweekly')` (1..15 -> 1, 16..end -> 2).
 */
export function getSideJobSalaryPeriodIndex(
  entry: Pick<SideJobEntryRecord, 'entryDate' | 'expectedPayDate'>,
  payPeriod: PayPeriodType,
): number {
  if (payPeriod === 'monthly') return 1;
  const workParsed = parseIsoDate(getEffectiveSideJobWorkDate(entry));
  if (!workParsed) return 1;

  if (payPeriod === 'weekly') {
    return getPeriodIndexForDay(workParsed.day, 'weekly');
  }

  const payParsed = entry.expectedPayDate ? parseIsoDate(entry.expectedPayDate) : null;
  if (
    payParsed &&
    payParsed.year === workParsed.year &&
    payParsed.month === workParsed.month &&
    payParsed.day <= 15
  ) {
    return 1;
  }

  return getPeriodIndexForDay(workParsed.day, 'biweekly');
}

/**
 * Routes a side-job entry or ISO pay date to Wave 1 (`day <= 15`) or Wave 2 (`day > 15`).
 */
export function getSideJobWave(
  entryOrDate: string | Pick<SideJobEntryRecord, 'expectedPayDate' | 'entryDate'>,
): 1 | 2 {
  const dateStr =
    typeof entryOrDate === 'string' ? entryOrDate : getEffectiveSideJobPayDate(entryOrDate);
  const parsed = parseIsoDate(dateStr);
  if (!parsed) return 1;
  return parsed.day <= 15 ? 1 : 2;
}

export interface CurrencySideJobTotals {
  collected: number;
  pending: number;
  collectedWave1: number;
  collectedWave2: number;
  pendingWave1: number;
  pendingWave2: number;
  wave1Total: number;
  wave2Total: number;
  total: number;
}

export interface SideJobsMonthSummary {
  profileCurrency: CurrencySideJobTotals;
  byCurrency: Record<string, CurrencySideJobTotals>;
  foreignCurrencies: Array<{ currency: string } & CurrencySideJobTotals>;
}

export interface SideJobsWorkMonthSummary extends SideJobsMonthSummary {
  byPeriod: Record<number, SideJobsMonthSummary>;
}

function createEmptyCurrencyTotals(): CurrencySideJobTotals {
  return {
    collected: 0,
    pending: 0,
    collectedWave1: 0,
    collectedWave2: 0,
    pendingWave1: 0,
    pendingWave2: 0,
    wave1Total: 0,
    wave2Total: 0,
    total: 0,
  };
}

function aggregateSideJobEntries(
  entries: readonly SideJobEntryRecord[],
  profileCurrency: string,
): SideJobsMonthSummary {
  const byCurrency: Record<string, CurrencySideJobTotals> = {};

  for (const entry of entries) {
    const cur = entry.currency || profileCurrency || 'ARS';
    const bucket = byCurrency[cur] ?? createEmptyCurrencyTotals();
    const wave = getSideJobWave(entry);
    if (wave === 1) {
      bucket.wave1Total += entry.amount;
    } else {
      bucket.wave2Total += entry.amount;
    }
    if (entry.collected) {
      bucket.collected += entry.amount;
      if (wave === 1) {
        bucket.collectedWave1 += entry.amount;
      } else {
        bucket.collectedWave2 += entry.amount;
      }
    } else {
      bucket.pending += entry.amount;
      if (wave === 1) {
        bucket.pendingWave1 += entry.amount;
      } else {
        bucket.pendingWave2 += entry.amount;
      }
    }
    bucket.total += entry.amount;
    byCurrency[cur] = bucket;
  }

  const profileTotals = byCurrency[profileCurrency] ?? createEmptyCurrencyTotals();
  const foreignCurrencies = Object.entries(byCurrency)
    .filter(([cur, totals]) => cur !== profileCurrency && totals.total > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, totals]) => ({ currency, ...totals }));

  return {
    profileCurrency: profileTotals,
    byCurrency,
    foreignCurrencies,
  };
}

/**
 * Aggregates side-job entries for a given `YYYY-MM` pay month by currency, collected state,
 * and payment wave (Wave 1: day <= 15, Wave 2: day > 15).
 */
export function summarizeSideJobsForMonth(
  entries: readonly SideJobEntryRecord[],
  targetMonthKey: string,
  profileCurrency: string,
): SideJobsMonthSummary {
  const matching = entries.filter((entry) => isSideJobEntryInPayMonth(entry, targetMonthKey));
  return aggregateSideJobEntries(matching, profileCurrency);
}

/**
 * Aggregates side-job entries for a given `YYYY-MM` work month (`entryDate`, fallback
 * `expectedPayDate`) by currency, collected state, payment wave, and salary period.
 */
export function summarizeSideJobsForWorkMonth(
  entries: readonly SideJobEntryRecord[],
  targetMonthKey: string,
  profileCurrency: string,
  payPeriod: PayPeriodType = 'biweekly',
): SideJobsWorkMonthSummary {
  const matching = entries.filter((entry) => isSideJobEntryInWorkMonth(entry, targetMonthKey));
  const overall = aggregateSideJobEntries(matching, profileCurrency);

  const groupedByPeriod = new Map<number, SideJobEntryRecord[]>();
  for (const entry of matching) {
    const pIdx = getSideJobSalaryPeriodIndex(entry, payPeriod);
    const list = groupedByPeriod.get(pIdx);
    if (list) {
      list.push(entry);
    } else {
      groupedByPeriod.set(pIdx, [entry]);
    }
  }

  const byPeriod: Record<number, SideJobsMonthSummary> = {};
  for (const [pIdx, periodEntries] of groupedByPeriod.entries()) {
    byPeriod[pIdx] = aggregateSideJobEntries(periodEntries, profileCurrency);
  }

  return {
    ...overall,
    byPeriod,
  };
}

/**
 * Resolves a valid parent side-job UUID from existing `sideJobs`.
 * Accepts `candidateSideJobId` only when it is a valid UUID present in `sideJobs`;
 * otherwise falls back to the first `sideJobs` item with a valid UUID, or `null`.
 */
export function resolveSideJobId(
  sideJobs: readonly Pick<SideJobRecord, 'id'>[],
  candidateSideJobId?: string | null,
): string | null {
  if (
    isValidUuid(candidateSideJobId) &&
    sideJobs.some((sj) => sj.id === candidateSideJobId)
  ) {
    return candidateSideJobId;
  }

  const firstValid = sideJobs.find((sj) => isValidUuid(sj.id));
  return firstValid ? firstValid.id : null;
}

/**
 * Normalizes cached `sideJobEntries` (for example from localStorage) so legacy
 * non-UUID sentinels like `"custom"` are replaced with a valid UUID without
 * dropping user entries.
 */
export function sanitizeCachedSideJobEntries(
  entries: unknown,
  sideJobs: readonly Pick<SideJobRecord, 'id'>[] = [],
  createId: () => string = () => crypto.randomUUID(),
): SideJobEntryRecord[] {
  if (!Array.isArray(entries)) return [];
  let fallbackId: string | null = resolveSideJobId(sideJobs);

  const sanitized: SideJobEntryRecord[] = [];
  for (const item of entries) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Partial<SideJobEntryRecord>;
    const normalizedExpectedPayDate = record.expectedPayDate ?? null;
    if (isValidUuid(record.sideJobId)) {
      sanitized.push({
        ...(record as SideJobEntryRecord),
        expectedPayDate: normalizedExpectedPayDate,
      });
      continue;
    }
    if (!fallbackId) {
      fallbackId = createId();
    }
    sanitized.push({
      ...(record as SideJobEntryRecord),
      sideJobId: fallbackId,
      expectedPayDate: normalizedExpectedPayDate,
    });
  }
  return sanitized;
}

/**
 * Normalizes cached `sideJobs` from localStorage so older snapshots missing 0026 fields
 * receive safe defaults.
 */
export function sanitizeCachedSideJobs(jobs: unknown): SideJobRecord[] {
  if (!Array.isArray(jobs)) return [];
  const result: SideJobRecord[] = [];
  for (const item of jobs) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Partial<SideJobRecord>;
    if (!isValidUuid(raw.id) || typeof raw.name !== 'string') continue;
    result.push({
      id: raw.id,
      name: raw.name,
      client: raw.client ?? '',
      rateType: raw.rateType === 'hourly' ? 'hourly' : 'fixed',
      defaultRate: Number(raw.defaultRate ?? 0),
      payFrequency:
        raw.payFrequency === 'weekly' ||
        raw.payFrequency === 'biweekly' ||
        raw.payFrequency === 'monthly'
          ? raw.payFrequency
          : 'per_entry',
      payDay1: raw.payDay1 ?? null,
      payDay2: raw.payDay2 ?? null,
      payWeekday: raw.payWeekday ?? null,
      payInArrears: raw.payInArrears ?? true,
      currency: raw.currency === 'USD' ? 'USD' : 'ARS',
      isActive: raw.isActive ?? true,
    });
  }
  return result;
}

export interface InFlightDefaultSideJob {
  id: string;
  promise: Promise<SideJobRecord>;
}

export interface InFlightRef<T> {
  current: T | null;
}

export interface PrepareSideJobParentOptions {
  sideJobs: readonly Pick<SideJobRecord, 'id'>[];
  candidateSideJobId?: string | null;
  inFlightRef: InFlightRef<InFlightDefaultSideJob>;
  createId?: () => string;
  createDefaultParent: (record: SideJobRecord) => Promise<void>;
  onDefaultParentCreated?: (record: SideJobRecord) => void;
}

export interface PreparedSideJobParent {
  sideJobId: string;
  ready: Promise<string>;
}

/**
 * Returns a valid UUID for the parent `side_jobs` row immediately (for optimistic UI)
 * and a `ready` promise that resolves once the parent row exists in persistence.
 * Concurrent calls while no valid parent exists share a single in-flight insert.
 */
export function prepareSideJobParent({
  sideJobs,
  candidateSideJobId,
  inFlightRef,
  createId = () => crypto.randomUUID(),
  createDefaultParent,
  onDefaultParentCreated,
}: PrepareSideJobParentOptions): PreparedSideJobParent {
  const existingId = resolveSideJobId(sideJobs, candidateSideJobId);
  if (existingId) {
    return {
      sideJobId: existingId,
      ready: Promise.resolve(existingId),
    };
  }

  if (inFlightRef.current) {
    const { id, promise } = inFlightRef.current;
    return {
      sideJobId: id,
      ready: promise.then((record) => record.id),
    };
  }

  const newSideJobId = createId();
  const defaultRecord = createDefaultSideJobRecord(newSideJobId);

  let createPromise: Promise<void>;
  try {
    createPromise = createDefaultParent(defaultRecord);
  } catch (err) {
    createPromise = Promise.reject(err);
  }

  const promise = createPromise
    .then(() => {
      onDefaultParentCreated?.(defaultRecord);
      return defaultRecord;
    })
    .finally(() => {
      if (inFlightRef.current?.id === newSideJobId) {
        inFlightRef.current = null;
      }
    });

  inFlightRef.current = { id: newSideJobId, promise };

  return {
    sideJobId: newSideJobId,
    ready: promise.then((record) => record.id),
  };
}

export interface SubmitSideJobEntryOptions {
  entry: NewSideJobEntryInput;
  defaultEntryDate: string;
  sideJobs: readonly Pick<SideJobRecord, 'id'>[];
  inFlightRef: InFlightRef<InFlightDefaultSideJob>;
  createId?: () => string;
  onOptimisticAdd: (entry: SideJobEntryRecord) => void;
  onRollback: (entryId: string) => void;
  createDefaultParent: (record: SideJobRecord) => Promise<void>;
  onDefaultParentCreated?: (record: SideJobRecord) => void;
  insertEntry: (entry: SideJobEntryRecord) => Promise<void>;
  onEntryError?: (error: unknown) => void;
}

/**
 * Adds a side-job entry optimistically with a valid parent UUID, ensures the
 * parent `side_jobs` row exists (deduplicating concurrent inserts), inserts the
 * entry, and rolls back the optimistic entry if either insert fails.
 */
export function submitSideJobEntry({
  entry,
  defaultEntryDate,
  sideJobs,
  inFlightRef,
  createId = () => crypto.randomUUID(),
  onOptimisticAdd,
  onRollback,
  createDefaultParent,
  onDefaultParentCreated,
  insertEntry,
  onEntryError,
}: SubmitSideJobEntryOptions): Promise<boolean> {
  const newId = createId();
  const entryDate = entry.entryDate || defaultEntryDate;

  const { sideJobId, ready } = prepareSideJobParent({
    sideJobs,
    candidateSideJobId: entry.sideJobId,
    inFlightRef,
    createId,
    createDefaultParent,
    onDefaultParentCreated,
  });

  const parentJob = sideJobs.find((sj) => sj.id === sideJobId) as
    | Partial<SideJobRecord>
    | undefined;
  const expectedPayDate =
    entry.expectedPayDate !== undefined && entry.expectedPayDate !== null && entry.expectedPayDate !== ''
      ? entry.expectedPayDate
      : computeExpectedPayDate(entryDate, parentJob);

  const optimisticEntry: SideJobEntryRecord = {
    ...entry,
    id: newId,
    sideJobId,
    entryDate,
    expectedPayDate,
  };

  onOptimisticAdd(optimisticEntry);

  return ready
    .then(async (resolvedSideJobId) => {
      const persistedEntry: SideJobEntryRecord = {
        ...optimisticEntry,
        sideJobId: resolvedSideJobId,
      };
      try {
        await insertEntry(persistedEntry);
        return true;
      } catch (err) {
        onRollback(newId);
        onEntryError?.(err);
        return false;
      }
    })
    .catch(() => {
      onRollback(newId);
      return false;
    });
}
