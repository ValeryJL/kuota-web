import { describe, expect, it } from 'vitest';
import { sanitizeCarryOverByMonth, setCarryOverForMonth } from './kuotaStore';

describe('sanitizeCarryOverByMonth', () => {
  it('returns an empty object for nullish, primitive, or array inputs', () => {
    expect(sanitizeCarryOverByMonth(null)).toEqual({});
    expect(sanitizeCarryOverByMonth(undefined)).toEqual({});
    expect(sanitizeCarryOverByMonth('2026-12')).toEqual({});
    expect(sanitizeCarryOverByMonth(12345)).toEqual({});
    expect(sanitizeCarryOverByMonth([1, 2, 3])).toEqual({});
  });

  it('keeps valid YYYY-MM keys with finite numbers and numeric strings, ignoring invalid entries', () => {
    const sanitized = sanitizeCarryOverByMonth({
      '2026-12': 15000.5,
      '2027-01': ' -3200.25 ',
      '2027-02': 0,
      '2027-3': 100,
      invalid: 500,
      '2027-04': Number.NaN,
      '2027-05': Number.POSITIVE_INFINITY,
      '2027-06': '',
      '2027-07': '   ',
      '2027-08': 'abc',
      '2027-09': null,
      '2027-10': true,
      '2027-11': { amount: 10 },
    });

    expect(sanitized).toEqual({
      '2026-12': 15000.5,
      '2027-01': -3200.25,
      '2027-02': 0,
    });
  });
});

describe('setCarryOverForMonth', () => {
  it('isolates overrides across 2026-12, 2027-01, and 2027-02 without mutating input', () => {
    const initial: Record<string, number> = {};
    const step1 = setCarryOverForMonth(initial, '2026-12', 25000);
    const step2 = setCarryOverForMonth(step1, '2027-01', -4500.5);
    const step3 = setCarryOverForMonth(step2, '2027-02', 0);

    expect(initial).toEqual({});
    expect(step1).toEqual({ '2026-12': 25000 });
    expect(step2).toEqual({ '2026-12': 25000, '2027-01': -4500.5 });
    expect(step3).toEqual({ '2026-12': 25000, '2027-01': -4500.5, '2027-02': 0 });
  });

  it('clears only the target month when reset to null', () => {
    const map = {
      '2026-12': 25000,
      '2027-01': 12000,
      '2027-02': 5000,
    };

    const next = setCarryOverForMonth(map, '2027-01', null);

    expect(next).toEqual({
      '2026-12': 25000,
      '2027-02': 5000,
    });
    expect(map).toEqual({
      '2026-12': 25000,
      '2027-01': 12000,
      '2027-02': 5000,
    });
  });

  it('ignores invalid month keys and non-finite values', () => {
    const map = { '2026-12': 10000 };

    expect(setCarryOverForMonth(map, '2027-1', 5000)).toEqual({ '2026-12': 10000 });
    expect(setCarryOverForMonth(map, '2027-01', Number.NaN)).toEqual({ '2026-12': 10000 });
    expect(setCarryOverForMonth(map, '2027-01', Number.POSITIVE_INFINITY)).toEqual({
      '2026-12': 10000,
    });
  });
});
