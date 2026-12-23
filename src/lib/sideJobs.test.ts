import { describe, expect, it, vi } from 'vitest';
import type { SideJobEntryRecord, SideJobRecord } from './kuotaStore';
import {
  DEFAULT_SIDE_JOB_NAME,
  isValidUuid,
  resolveSideJobId,
  sanitizeCachedSideJobEntries,
  submitSideJobEntry,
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
