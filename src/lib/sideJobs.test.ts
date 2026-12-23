import { describe, expect, it, vi } from 'vitest';
import type { SideJobEntryRecord, SideJobRecord } from './kuotaStore';
import {
  computeExpectedPayDate,
  DEFAULT_SIDE_JOB_NAME,
  getEffectiveSideJobPayDate,
  getEffectiveSideJobWorkDate,
  getSideJobSalaryPeriodIndex,
  getSideJobWave,
  isSideJobEntryInPayMonth,
  isSideJobEntryInWorkMonth,
  isValidUuid,
  resolveSideJobId,
  sanitizeCachedSideJobEntries,
  sanitizeCachedSideJobs,
  submitSideJobEntry,
  summarizeSideJobsForMonth,
  summarizeSideJobsForWorkMonth,
  type InFlightDefaultSideJob,
  type InFlightRef,
  type NewSideJobEntryInput,
} from './sideJobs';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';
const UUID_4 = '44444444-4444-4444-8444-444444444444';
const UUID_5 = '55555555-5555-4555-8555-555555555555';

function makeEntryInput(overrides: Partial<NewSideJobEntryInput> = {}): NewSideJobEntryInput {
  return {
    description: 'Freelance landing page',
    rateType: 'fixed',
    hours: 0,
    hourlyRate: 0,
    amount: 50000,
    currency: 'ARS',
    collected: false,
    collectedAt: null,
    entryDate: '2026-12-23',
    notes: '',
    ...overrides,
  };
}

function createDeferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('isValidUuid', () => {
  it('accepts standard lowercase and uppercase UUIDs', () => {
    expect(isValidUuid(UUID_1)).toBe(true);
    expect(isValidUuid(UUID_1.toUpperCase())).toBe(true);
  });

  it.each(['custom', '', '   ', '1234', '11111111-1111-4111-8111-11111111111g', null, undefined])(
    'rejects invalid UUID value %p',
    (value) => {
      expect(isValidUuid(value)).toBe(false);
    },
  );
});

describe('resolveSideJobId', () => {
  it('returns null when sideJobs is empty and no candidate is given', () => {
    expect(resolveSideJobId([])).toBeNull();
  });

  it('rejects "custom" and unknown UUIDs when sideJobs is empty', () => {
    expect(resolveSideJobId([], 'custom')).toBeNull();
    expect(resolveSideJobId([], UUID_1)).toBeNull();
  });

  it('returns the candidate when it is a valid UUID present in sideJobs', () => {
    const sideJobs = [{ id: UUID_1 }, { id: UUID_2 }];
    expect(resolveSideJobId(sideJobs, UUID_2)).toBe(UUID_2);
  });

  it('rejects "custom", invalid strings, and unknown UUIDs and falls back to an existing valid parent', () => {
    const sideJobs = [{ id: UUID_1 }, { id: UUID_2 }];
    expect(resolveSideJobId(sideJobs, 'custom')).toBe(UUID_1);
    expect(resolveSideJobId(sideJobs, 'not-a-uuid')).toBe(UUID_1);
    expect(resolveSideJobId(sideJobs, UUID_3)).toBe(UUID_1);
  });

  it('ignores non-UUID records inside sideJobs', () => {
    expect(resolveSideJobId([{ id: 'custom' }], 'custom')).toBeNull();
    expect(resolveSideJobId([{ id: 'custom' }, { id: UUID_2 }], 'custom')).toBe(UUID_2);
  });
});

describe('sanitizeCachedSideJobEntries', () => {
  it('replaces legacy "custom" sideJobId values with a valid UUID without dropping entries', () => {
    const legacyEntry: SideJobEntryRecord = {
      id: UUID_1,
      sideJobId: 'custom',
      description: 'Legacy cached job',
      rateType: 'fixed',
      hours: 0,
      hourlyRate: 0,
      amount: 12000,
      currency: 'ARS',
      collected: true,
      collectedAt: '2026-12-01T12:00:00Z',
      entryDate: '2026-12-01',
      expectedPayDate: null,
      notes: '',
    };
    const validEntry: SideJobEntryRecord = {
      ...legacyEntry,
      id: UUID_2,
      sideJobId: UUID_3,
    };

    const sanitized = sanitizeCachedSideJobEntries([legacyEntry, validEntry], [], () => UUID_4);

    expect(sanitized).toHaveLength(2);
    expect(sanitized[0].sideJobId).toBe(UUID_4);
    expect(sanitized[0].description).toBe('Legacy cached job');
    expect(sanitized[1].sideJobId).toBe(UUID_3);
  });

  it('reuses an existing valid sideJobs parent UUID when sanitizing legacy entries', () => {
    const legacyEntry = {
      id: UUID_1,
      sideJobId: 'custom',
      description: 'Legacy',
      rateType: 'fixed',
      hours: 0,
      hourlyRate: 0,
      amount: 5000,
      currency: 'ARS',
      collected: false,
      collectedAt: null,
      entryDate: '2026-12-02',
      notes: '',
    };

    const sanitized = sanitizeCachedSideJobEntries([legacyEntry], [{ id: UUID_2 }], () => UUID_4);
    expect(sanitized[0].sideJobId).toBe(UUID_2);
  });

  it('handles non-array and malformed cache values safely', () => {
    expect(sanitizeCachedSideJobEntries(null)).toEqual([]);
    expect(sanitizeCachedSideJobEntries([null, 'bad'])).toEqual([]);
  });
});

describe('submitSideJobEntry', () => {
  it('creates a default parent row with a UUID when sideJobs is empty and rejects "custom"', async () => {
    const ids = [UUID_1, UUID_2];
    let idx = 0;
    const createId = () => ids[idx++];

    const entries: SideJobEntryRecord[] = [];
    const sideJobs: SideJobRecord[] = [];
    const inFlightRef: InFlightRef<InFlightDefaultSideJob> = { current: null };

    const createDefaultParent = vi.fn(async () => {});
    const insertEntry = vi.fn(async () => {});

    const ok = await submitSideJobEntry({
      entry: makeEntryInput({ sideJobId: 'custom' }),
      defaultEntryDate: '2026-12-01',
      sideJobs,
      inFlightRef,
      createId,
      onOptimisticAdd: (item) => entries.push(item),
      onRollback: (id) => {
        const i = entries.findIndex((e) => e.id === id);
        if (i >= 0) entries.splice(i, 1);
      },
      createDefaultParent,
      onDefaultParentCreated: (record) => sideJobs.push(record),
      insertEntry,
    });

    expect(ok).toBe(true);
    expect(createDefaultParent).toHaveBeenCalledTimes(1);
    expect(createDefaultParent).toHaveBeenCalledWith({
      id: UUID_2,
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
    });
    expect(sideJobs).toHaveLength(1);
    expect(sideJobs[0].id).toBe(UUID_2);
    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe(UUID_1);
    expect(entries[0].sideJobId).toBe(UUID_2);
    expect(entries[0].sideJobId).not.toBe('custom');
    expect(insertEntry).toHaveBeenCalledWith(expect.objectContaining({ id: UUID_1, sideJobId: UUID_2 }));
    expect(inFlightRef.current).toBeNull();
  });

  it('reuses an existing valid parent UUID without inserting a new side_jobs row', async () => {
    const entries: SideJobEntryRecord[] = [];
    const inFlightRef: InFlightRef<InFlightDefaultSideJob> = { current: null };
    const createDefaultParent = vi.fn(async () => {});
    const insertEntry = vi.fn(async () => {});

    const ok = await submitSideJobEntry({
      entry: makeEntryInput({ sideJobId: UUID_2 }),
      defaultEntryDate: '2026-12-01',
      sideJobs: [{ id: UUID_1 }, { id: UUID_2 }],
      inFlightRef,
      createId: () => UUID_3,
      onOptimisticAdd: (item) => entries.push(item),
      onRollback: vi.fn(),
      createDefaultParent,
      insertEntry,
    });

    expect(ok).toBe(true);
    expect(createDefaultParent).not.toHaveBeenCalled();
    expect(entries[0].sideJobId).toBe(UUID_2);
    expect(insertEntry).toHaveBeenCalledWith(expect.objectContaining({ id: UUID_3, sideJobId: UUID_2 }));
  });

  it('deduplicates rapid back-to-back submissions so they share one default parent row', async () => {
    const ids = [UUID_1, UUID_2, UUID_3];
    let idx = 0;
    const createId = () => ids[idx++];

    const entries: SideJobEntryRecord[] = [];
    const sideJobs: SideJobRecord[] = [];
    const inFlightRef: InFlightRef<InFlightDefaultSideJob> = { current: null };
    const deferredParent = createDeferred<void>();

    const createDefaultParent = vi.fn(() => deferredParent.promise);
    const insertEntry = vi.fn(async () => {});

    const first = submitSideJobEntry({
      entry: makeEntryInput({ description: 'First job' }),
      defaultEntryDate: '2026-12-01',
      sideJobs,
      inFlightRef,
      createId,
      onOptimisticAdd: (item) => entries.push(item),
      onRollback: vi.fn(),
      createDefaultParent,
      onDefaultParentCreated: (record) => sideJobs.push(record),
      insertEntry,
    });

    const second = submitSideJobEntry({
      entry: makeEntryInput({ description: 'Second job' }),
      defaultEntryDate: '2026-12-01',
      sideJobs,
      inFlightRef,
      createId,
      onOptimisticAdd: (item) => entries.push(item),
      onRollback: vi.fn(),
      createDefaultParent,
      onDefaultParentCreated: (record) => sideJobs.push(record),
      insertEntry,
    });

    // Both optimistic entries immediately share the same generated parent UUID.
    expect(entries).toHaveLength(2);
    expect(entries[0].sideJobId).toBe(UUID_2);
    expect(entries[1].sideJobId).toBe(UUID_2);
    expect(createDefaultParent).toHaveBeenCalledTimes(1);

    deferredParent.resolve();
    const [ok1, ok2] = await Promise.all([first, second]);

    expect(ok1).toBe(true);
    expect(ok2).toBe(true);
    expect(sideJobs).toHaveLength(1);
    expect(insertEntry).toHaveBeenCalledTimes(2);
    expect(insertEntry).toHaveBeenNthCalledWith(1, expect.objectContaining({ id: UUID_1, sideJobId: UUID_2 }));
    expect(insertEntry).toHaveBeenNthCalledWith(2, expect.objectContaining({ id: UUID_3, sideJobId: UUID_2 }));
    expect(inFlightRef.current).toBeNull();
  });

  it('rolls back all optimistic entries if the side_jobs insert fails and allows a subsequent retry', async () => {
    const ids = [UUID_1, UUID_2, UUID_3, UUID_4, UUID_5];
    let idx = 0;
    const createId = () => ids[idx++];

    const entries: SideJobEntryRecord[] = [];
    const sideJobs: SideJobRecord[] = [];
    const inFlightRef: InFlightRef<InFlightDefaultSideJob> = { current: null };
    const deferredParent = createDeferred<void>();

    const createDefaultParent = vi.fn(() => deferredParent.promise);
    const insertEntry = vi.fn(async () => {});

    const removeEntry = (id: string) => {
      const i = entries.findIndex((e) => e.id === id);
      if (i >= 0) entries.splice(i, 1);
    };

    const first = submitSideJobEntry({
      entry: makeEntryInput({ description: 'First job' }),
      defaultEntryDate: '2026-12-01',
      sideJobs,
      inFlightRef,
      createId,
      onOptimisticAdd: (item) => entries.push(item),
      onRollback: removeEntry,
      createDefaultParent,
      onDefaultParentCreated: (record) => sideJobs.push(record),
      insertEntry,
    });

    const second = submitSideJobEntry({
      entry: makeEntryInput({ description: 'Second job' }),
      defaultEntryDate: '2026-12-01',
      sideJobs,
      inFlightRef,
      createId,
      onOptimisticAdd: (item) => entries.push(item),
      onRollback: removeEntry,
      createDefaultParent,
      onDefaultParentCreated: (record) => sideJobs.push(record),
      insertEntry,
    });

    deferredParent.reject(new Error('DB unavailable'));
    const [ok1, ok2] = await Promise.all([first, second]);

    expect(ok1).toBe(false);
    expect(ok2).toBe(false);
    expect(entries).toHaveLength(0);
    expect(sideJobs).toHaveLength(0);
    expect(insertEntry).not.toHaveBeenCalled();
    expect(inFlightRef.current).toBeNull();

    // A later retry should create a fresh parent row and succeed.
    const retryParent = vi.fn(async () => {});
    const retryOk = await submitSideJobEntry({
      entry: makeEntryInput({ description: 'Retry job' }),
      defaultEntryDate: '2026-12-01',
      sideJobs,
      inFlightRef,
      createId,
      onOptimisticAdd: (item) => entries.push(item),
      onRollback: removeEntry,
      createDefaultParent: retryParent,
      onDefaultParentCreated: (record) => sideJobs.push(record),
      insertEntry,
    });

    expect(retryOk).toBe(true);
    expect(retryParent).toHaveBeenCalledTimes(1);
    expect(entries).toHaveLength(1);
    expect(entries[0].sideJobId).toBe(UUID_5);
  });

  it('rolls back the optimistic entry and reports error if side_job_entries insert fails', async () => {
    const entries: SideJobEntryRecord[] = [];
    const sideJobs: SideJobRecord[] = [];
    const inFlightRef: InFlightRef<InFlightDefaultSideJob> = { current: null };
    const entryError = new Error('RLS violation');
    const onEntryError = vi.fn();

    const ids = [UUID_1, UUID_2];
    let idx = 0;

    const ok = await submitSideJobEntry({
      entry: makeEntryInput(),
      defaultEntryDate: '2026-12-01',
      sideJobs,
      inFlightRef,
      createId: () => ids[idx++],
      onOptimisticAdd: (item) => entries.push(item),
      onRollback: (id) => {
        const i = entries.findIndex((e) => e.id === id);
        if (i >= 0) entries.splice(i, 1);
      },
      createDefaultParent: async () => {},
      onDefaultParentCreated: (record) => sideJobs.push(record),
      insertEntry: async () => {
        throw entryError;
      },
      onEntryError,
    });

    expect(ok).toBe(false);
    expect(entries).toHaveLength(0);
    expect(sideJobs).toHaveLength(1);
    expect(onEntryError).toHaveBeenCalledWith(entryError);
  });
});

describe('computeExpectedPayDate', () => {
  it('returns entryDate for per_entry or missing job', () => {
    expect(computeExpectedPayDate('2026-03-10')).toBe('2026-03-10');
    expect(computeExpectedPayDate('2026-03-10', null)).toBe('2026-03-10');
    expect(computeExpectedPayDate('2026-03-10', { payFrequency: 'per_entry' })).toBe('2026-03-10');
  });

  it('computes biweekly pay dates (1-15 -> 16th same month Wave 2; 16-end -> 1st next month Wave 1)', () => {
    const biweekly = { payFrequency: 'biweekly' as const, payDay1: 1, payDay2: 16 };
    expect(computeExpectedPayDate('2026-03-01', biweekly)).toBe('2026-03-16');
    expect(computeExpectedPayDate('2026-03-15', biweekly)).toBe('2026-03-16');
    expect(computeExpectedPayDate('2026-03-16', biweekly)).toBe('2026-04-01');
    expect(computeExpectedPayDate('2026-03-31', biweekly)).toBe('2026-04-01');
  });

  it('rolls biweekly December 16+ over to January next year', () => {
    const biweekly = { payFrequency: 'biweekly' as const };
    expect(computeExpectedPayDate('2026-12-16', biweekly)).toBe('2027-01-01');
    expect(computeExpectedPayDate('2026-12-31', biweekly)).toBe('2027-01-01');
  });

  it('clamps biweekly custom pay days to February 28/29', () => {
    const biweeklyCustom = { payFrequency: 'biweekly' as const, payDay1: 30, payDay2: 30 };
    expect(computeExpectedPayDate('2026-02-10', biweeklyCustom)).toBe('2026-02-28');
    expect(computeExpectedPayDate('2028-02-10', biweeklyCustom)).toBe('2028-02-29');
    expect(computeExpectedPayDate('2026-01-20', biweeklyCustom)).toBe('2026-02-28');
    expect(computeExpectedPayDate('2028-01-20', biweeklyCustom)).toBe('2028-02-29');
  });

  it('computes weekly pay date as next date on or after entryDate matching payWeekday (0=Sun..6=Sat)', () => {
    // 2026-03-09 is Monday (1)
    expect(computeExpectedPayDate('2026-03-09', { payFrequency: 'weekly', payWeekday: 5 })).toBe('2026-03-13'); // Friday
    expect(computeExpectedPayDate('2026-03-13', { payFrequency: 'weekly', payWeekday: 5 })).toBe('2026-03-13'); // Same Friday
    expect(computeExpectedPayDate('2026-03-14', { payFrequency: 'weekly', payWeekday: 5 })).toBe('2026-03-20'); // Saturday -> next Friday
    expect(computeExpectedPayDate('2026-03-11', { payFrequency: 'weekly', payWeekday: 0 })).toBe('2026-03-15'); // Wednesday -> Sunday
    // Month & year boundary rollover: 2026-12-30 (Wed) -> Friday 2027-01-01
    expect(computeExpectedPayDate('2026-12-30', { payFrequency: 'weekly', payWeekday: 5 })).toBe('2027-01-01');
  });

  it('computes monthly pay date in arrears and current month with clamping', () => {
    expect(
      computeExpectedPayDate('2026-03-12', { payFrequency: 'monthly', payDay1: 5, payInArrears: true }),
    ).toBe('2026-04-05');
    expect(
      computeExpectedPayDate('2026-12-20', { payFrequency: 'monthly', payDay1: 1, payInArrears: true }),
    ).toBe('2027-01-01');
    expect(
      computeExpectedPayDate('2026-01-10', { payFrequency: 'monthly', payDay1: 31, payInArrears: true }),
    ).toBe('2026-02-28');
    expect(
      computeExpectedPayDate('2028-01-10', { payFrequency: 'monthly', payDay1: 31, payInArrears: true }),
    ).toBe('2028-02-29');
    expect(
      computeExpectedPayDate('2026-02-10', { payFrequency: 'monthly', payDay1: 31, payInArrears: false }),
    ).toBe('2026-02-28');
    expect(
      computeExpectedPayDate('2026-03-10', { payFrequency: 'monthly', payDay1: 20, payInArrears: false }),
    ).toBe('2026-03-20');
  });
});

describe('side job wave routing, pay month attribution, and multi-currency summary', () => {
  it('routes day <= 15 to Wave 1 and day > 15 to Wave 2 without being shifted by collectedAt', () => {
    const entry: SideJobEntryRecord = {
      id: UUID_1,
      sideJobId: UUID_2,
      description: 'QA sprint',
      rateType: 'fixed',
      hours: 0,
      hourlyRate: 0,
      amount: 100000,
      currency: 'ARS',
      collected: true,
      collectedAt: '2026-05-03T15:00:00Z', // collected late in May
      entryDate: '2026-03-20',
      expectedPayDate: '2026-04-01', // belongs to April Wave 1!
      notes: '',
    };

    expect(getEffectiveSideJobPayDate(entry)).toBe('2026-04-01');
    expect(isSideJobEntryInPayMonth(entry, '2026-04')).toBe(true);
    expect(isSideJobEntryInPayMonth(entry, '2026-05')).toBe(false);
    expect(getSideJobWave(entry)).toBe(1);
    expect(getSideJobWave('2026-04-15')).toBe(1);
    expect(getSideJobWave('2026-04-16')).toBe(2);
  });

  it('summarizes Wave 1/Wave 2 collected, pending, and foreign currency totals cleanly', () => {
    const entries: SideJobEntryRecord[] = [
      {
        id: UUID_1,
        sideJobId: UUID_5,
        description: 'Collected W1 ARS',
        rateType: 'fixed',
        hours: 0,
        hourlyRate: 0,
        amount: 40000,
        currency: 'ARS',
        collected: true,
        collectedAt: '2026-05-10T10:00:00Z', // late collection does not move out of April
        entryDate: '2026-03-25',
        expectedPayDate: '2026-04-01',
        notes: '',
      },
      {
        id: UUID_2,
        sideJobId: UUID_5,
        description: 'Collected W2 ARS',
        rateType: 'hourly',
        hours: 5,
        hourlyRate: 12000,
        amount: 60000,
        currency: 'ARS',
        collected: true,
        collectedAt: '2026-04-17T10:00:00Z',
        entryDate: '2026-04-10',
        expectedPayDate: '2026-04-16',
        notes: '',
      },
      {
        id: UUID_3,
        sideJobId: UUID_5,
        description: 'Pending W2 ARS',
        rateType: 'fixed',
        hours: 0,
        hourlyRate: 0,
        amount: 25000,
        currency: 'ARS',
        collected: false,
        collectedAt: null,
        entryDate: '2026-04-12',
        expectedPayDate: '2026-04-20',
        notes: '',
      },
      {
        id: UUID_4,
        sideJobId: UUID_5,
        description: 'USD freelance',
        rateType: 'fixed',
        hours: 0,
        hourlyRate: 0,
        amount: 300,
        currency: 'USD',
        collected: true,
        collectedAt: '2026-04-05T10:00:00Z',
        entryDate: '2026-04-05',
        expectedPayDate: '2026-04-05',
        notes: '',
      },
      {
        id: '66666666-6666-4666-8666-666666666666',
        sideJobId: UUID_5,
        description: 'USD pending',
        rateType: 'fixed',
        hours: 0,
        hourlyRate: 0,
        amount: 150,
        currency: 'USD',
        collected: false,
        collectedAt: null,
        entryDate: '2026-04-18',
        expectedPayDate: '2026-04-25',
        notes: '',
      },
      {
        id: '77777777-7777-4777-8777-777777777777',
        sideJobId: UUID_5,
        description: 'Next month entry (ignored)',
        rateType: 'fixed',
        hours: 0,
        hourlyRate: 0,
        amount: 999999,
        currency: 'ARS',
        collected: true,
        collectedAt: '2026-04-29T10:00:00Z',
        entryDate: '2026-04-20',
        expectedPayDate: '2026-05-01',
        notes: '',
      },
    ];

    const summary = summarizeSideJobsForMonth(entries, '2026-04', 'ARS');

    expect(summary.profileCurrency.collected).toBe(100000);
    expect(summary.profileCurrency.collectedWave1).toBe(40000);
    expect(summary.profileCurrency.collectedWave2).toBe(60000);
    expect(summary.profileCurrency.pending).toBe(25000);
    expect(summary.profileCurrency.pendingWave1).toBe(0);
    expect(summary.profileCurrency.pendingWave2).toBe(25000);
    expect(summary.profileCurrency.wave1Total).toBe(40000);
    expect(summary.profileCurrency.wave2Total).toBe(85000);
    expect(summary.profileCurrency.total).toBe(125000);

    expect(summary.foreignCurrencies).toHaveLength(1);
    expect(summary.foreignCurrencies[0]).toMatchObject({
      currency: 'USD',
      collected: 300,
      collectedWave1: 300,
      pending: 150,
      pendingWave2: 150,
      wave1Total: 300,
      wave2Total: 150,
      total: 450,
    });
  });

  it('normalizes legacy cached sideJobs records safely', () => {
    const normalized = sanitizeCachedSideJobs([
      { id: UUID_1, name: 'Legacy Job', rateType: 'hourly', defaultRate: 5000 },
      { id: 'bad', name: 'Ignored' },
    ]);
    expect(normalized).toHaveLength(1);
    expect(normalized[0]).toMatchObject({
      id: UUID_1,
      name: 'Legacy Job',
      payFrequency: 'per_entry',
      payInArrears: true,
      currency: 'ARS',
      isActive: true,
    });
  });
});

describe('work month attribution, salary period mapping, and work month summary', () => {
  it('groups entries by work month (entryDate with fallback to expectedPayDate) independently of pay month', () => {
    const decWorkedPaidJan: SideJobEntryRecord = {
      id: UUID_1,
      sideJobId: UUID_5,
      description: 'Late Dec work paid Jan 1',
      rateType: 'fixed',
      hours: 0,
      hourlyRate: 0,
      amount: 80000,
      currency: 'ARS',
      collected: false,
      collectedAt: null,
      entryDate: '2026-12-23',
      expectedPayDate: '2027-01-01',
      notes: '',
    };

    expect(getEffectiveSideJobWorkDate(decWorkedPaidJan)).toBe('2026-12-23');
    expect(isSideJobEntryInWorkMonth(decWorkedPaidJan, '2026-12')).toBe(true);
    expect(isSideJobEntryInWorkMonth(decWorkedPaidJan, '2027-01')).toBe(false);
    // Pay month still attributes cashflow to January (Wave 1)
    expect(isSideJobEntryInPayMonth(decWorkedPaidJan, '2027-01')).toBe(true);
    expect(isSideJobEntryInPayMonth(decWorkedPaidJan, '2026-12')).toBe(false);

    // Fallback to expectedPayDate when entryDate is empty
    expect(
      isSideJobEntryInWorkMonth({ entryDate: '', expectedPayDate: '2026-12-16' }, '2026-12'),
    ).toBe(true);
    expect(isSideJobEntryInWorkMonth({ entryDate: '', expectedPayDate: null }, '2026-12')).toBe(
      false,
    );
  });

  it('maps side-job entries to the right salary period across biweekly, weekly, and monthly modes', () => {
    // Biweekly: Dec 23 paid Jan 1 -> Dec 2ª Quincena
    expect(
      getSideJobSalaryPeriodIndex(
        { entryDate: '2026-12-23', expectedPayDate: '2027-01-01' },
        'biweekly',
      ),
    ).toBe(2);

    // Biweekly: Dec work paid Dec 1 (same month, day <= 15) -> Dec 1ª Quincena
    expect(
      getSideJobSalaryPeriodIndex(
        { entryDate: '2026-12-20', expectedPayDate: '2026-12-01' },
        'biweekly',
      ),
    ).toBe(1);
    expect(
      getSideJobSalaryPeriodIndex(
        { entryDate: '2026-12-03', expectedPayDate: '2026-12-01' },
        'biweekly',
      ),
    ).toBe(1);

    // Biweekly: Dec 10 paid Dec 16 -> Dec 1ª Quincena
    expect(
      getSideJobSalaryPeriodIndex(
        { entryDate: '2026-12-10', expectedPayDate: '2026-12-16' },
        'biweekly',
      ),
    ).toBe(1);

    // Biweekly: Dec 18 paid Dec 20 (same month, day > 15) -> falls back to entryDay (18 -> 2ª Q)
    expect(
      getSideJobSalaryPeriodIndex(
        { entryDate: '2026-12-18', expectedPayDate: '2026-12-20' },
        'biweekly',
      ),
    ).toBe(2);

    // Biweekly: missing expectedPayDate falls back to entryDate day
    expect(
      getSideJobSalaryPeriodIndex({ entryDate: '2026-12-25', expectedPayDate: null }, 'biweekly'),
    ).toBe(2);

    // Weekly: maps strictly by entryDate day
    expect(
      getSideJobSalaryPeriodIndex(
        { entryDate: '2026-12-10', expectedPayDate: '2026-12-16' },
        'weekly',
      ),
    ).toBe(2);
    expect(
      getSideJobSalaryPeriodIndex(
        { entryDate: '2026-12-23', expectedPayDate: '2027-01-01' },
        'weekly',
      ),
    ).toBe(4);

    // Monthly: always Period 1
    expect(
      getSideJobSalaryPeriodIndex(
        { entryDate: '2026-12-23', expectedPayDate: '2027-01-01' },
        'monthly',
      ),
    ).toBe(1);
  });

  it('summarizes work month entries by currency, collected/pending, wave, and salary period', () => {
    const entries: SideJobEntryRecord[] = [
      {
        id: UUID_1,
        sideJobId: UUID_5,
        description: 'Dec 10 paid Dec 16 (Q1, Wave 2)',
        rateType: 'fixed',
        hours: 0,
        hourlyRate: 0,
        amount: 50000,
        currency: 'ARS',
        collected: true,
        collectedAt: '2026-12-16T10:00:00Z',
        entryDate: '2026-12-10',
        expectedPayDate: '2026-12-16',
        notes: '',
      },
      {
        id: UUID_2,
        sideJobId: UUID_5,
        description: 'Dec 18 paid Dec 1 (Q1, Wave 1)',
        rateType: 'fixed',
        hours: 0,
        hourlyRate: 0,
        amount: 20000,
        currency: 'ARS',
        collected: false,
        collectedAt: null,
        entryDate: '2026-12-18',
        expectedPayDate: '2026-12-01',
        notes: '',
      },
      {
        id: UUID_3,
        sideJobId: UUID_5,
        description: 'Dec 23 paid Jan 1 (Q2, Wave 1 next month)',
        rateType: 'fixed',
        hours: 0,
        hourlyRate: 0,
        amount: 75000,
        currency: 'ARS',
        collected: false,
        collectedAt: null,
        entryDate: '2026-12-23',
        expectedPayDate: '2027-01-01',
        notes: '',
      },
      {
        id: UUID_4,
        sideJobId: UUID_5,
        description: 'Dec 24 USD paid Jan 1 (Q2, USD)',
        rateType: 'fixed',
        hours: 0,
        hourlyRate: 0,
        amount: 200,
        currency: 'USD',
        collected: true,
        collectedAt: '2027-01-01T12:00:00Z',
        entryDate: '2026-12-24',
        expectedPayDate: '2027-01-01',
        notes: '',
      },
      {
        id: '66666666-6666-4666-8666-666666666666',
        sideJobId: UUID_5,
        description: 'Nov 25 paid Dec 1 (excluded from Dec work month)',
        rateType: 'fixed',
        hours: 0,
        hourlyRate: 0,
        amount: 999999,
        currency: 'ARS',
        collected: true,
        collectedAt: '2026-12-01T12:00:00Z',
        entryDate: '2026-11-25',
        expectedPayDate: '2026-12-01',
        notes: '',
      },
    ];

    const summary = summarizeSideJobsForWorkMonth(entries, '2026-12', 'ARS', 'biweekly');

    // Overall work month totals exclude Nov 25 entry and include Dec 23 paid Jan 1
    expect(summary.profileCurrency.collected).toBe(50000);
    expect(summary.profileCurrency.collectedWave2).toBe(50000);
    expect(summary.profileCurrency.pending).toBe(95000);
    expect(summary.profileCurrency.pendingWave1).toBe(95000);
    expect(summary.profileCurrency.wave1Total).toBe(95000);
    expect(summary.profileCurrency.wave2Total).toBe(50000);
    expect(summary.profileCurrency.total).toBe(145000);

    // Period 1 (1ª Quincena): Dec 10 paid Dec 16 (50k collected) + Dec 18 paid Dec 1 (20k pending)
    expect(summary.byPeriod[1]?.profileCurrency).toMatchObject({
      collected: 50000,
      pending: 20000,
      total: 70000,
    });
    expect(summary.byPeriod[1]?.foreignCurrencies).toHaveLength(0);

    // Period 2 (2ª Quincena): Dec 23 paid Jan 1 (75k pending) + Dec 24 USD (200 collected)
    expect(summary.byPeriod[2]?.profileCurrency).toMatchObject({
      collected: 0,
      pending: 75000,
      total: 75000,
    });
    expect(summary.byPeriod[2]?.foreignCurrencies).toHaveLength(1);
    expect(summary.byPeriod[2]?.foreignCurrencies[0]).toMatchObject({
      currency: 'USD',
      collected: 200,
      pending: 0,
      total: 200,
    });

    // Monthly mode folds all December work-month entries into Period 1
    const monthlySummary = summarizeSideJobsForWorkMonth(entries, '2026-12', 'ARS', 'monthly');
    expect(monthlySummary.byPeriod[1]?.profileCurrency.total).toBe(145000);
    expect(monthlySummary.byPeriod[2]).toBeUndefined();
  });
});
