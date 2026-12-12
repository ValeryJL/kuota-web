import { describe, expect, it } from 'vitest';
import { matchesSpaceFilter, resolveEffectiveSpaceId } from '../components/AnalyticsView';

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

describe('resolveEffectiveSpaceId', () => {
  const personalIds = new Set(['personal-space']);

  it('prioritizes card.spaceId when a card is reassigned to a shared space while plan.spaceId is null', () => {
    const cardSpaceById = new Map<string, string | null>([['card-1', 'casa']]);
    const effective = resolveEffectiveSpaceId('card-1', null, cardSpaceById);

    expect(effective).toBe('casa');
    expect(matchesSpaceFilter(effective, 'casa', personalIds)).toBe(true);
    expect(matchesSpaceFilter(effective, 'personal', personalIds)).toBe(false);
  });

  it('prioritizes card.spaceId when a card is moved back to Personal while plan.spaceId still holds old shared space', () => {
    const cardSpaceById = new Map<string, string | null>([['card-1', null]]);
    const effective = resolveEffectiveSpaceId('card-1', 'casa', cardSpaceById);

    expect(effective).toBeNull();
    expect(matchesSpaceFilter(effective, 'personal', personalIds)).toBe(true);
    expect(matchesSpaceFilter(effective, 'casa', personalIds)).toBe(false);
  });

  it('falls back to plan.spaceId when there is no card', () => {
    const cardSpaceById = new Map<string, string | null>();
    expect(resolveEffectiveSpaceId(null, 'casa', cardSpaceById)).toBe('casa');
    expect(resolveEffectiveSpaceId(null, null, cardSpaceById)).toBeNull();
  });
});
