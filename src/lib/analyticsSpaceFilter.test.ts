import { describe, expect, it } from 'vitest';
import { matchesSpaceFilter } from '../components/AnalyticsView';

describe('matchesSpaceFilter', () => {
  const personalIds = new Set(['personal-space']);

  it('Todos matches every item', () => {
    expect(matchesSpaceFilter(null, 'all', personalIds)).toBe(true);
    expect(matchesSpaceFilter('personal-space', 'all', personalIds)).toBe(true);
    expect(matchesSpaceFilter('casa', 'all', personalIds)).toBe(true);
  });

  it('Personal matches null spaceId and personal spaces, not shared ones', () => {
    expect(matchesSpaceFilter(null, 'personal', personalIds)).toBe(true);
    expect(matchesSpaceFilter('personal-space', 'personal', personalIds)).toBe(true);
    expect(matchesSpaceFilter('casa', 'personal', personalIds)).toBe(false);
  });

  it('a shared space matches only its own spaceId', () => {
    expect(matchesSpaceFilter('casa', 'casa', personalIds)).toBe(true);
    expect(matchesSpaceFilter(null, 'casa', personalIds)).toBe(false);
    expect(matchesSpaceFilter('other', 'casa', personalIds)).toBe(false);
  });
});
