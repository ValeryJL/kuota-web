import type { SideJobEntryRecord, SideJobRecord } from './kuotaStore';

export type NewSideJobEntryInput = Omit<SideJobEntryRecord, 'id' | 'sideJobId'> & {
  sideJobId?: string;
};

export const DEFAULT_SIDE_JOB_NAME = 'Trabajos aparte';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    const record = item as SideJobEntryRecord;
    if (isValidUuid(record.sideJobId)) {
      sanitized.push(record);
      continue;
    }
    if (!fallbackId) {
      fallbackId = createId();
    }
    sanitized.push({ ...record, sideJobId: fallbackId });
  }
  return sanitized;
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

  const optimisticEntry: SideJobEntryRecord = {
    ...entry,
    id: newId,
    sideJobId,
    entryDate,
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
