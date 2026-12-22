import { describe, expect, it } from 'vitest';
import { BrainNoticeSchema, CREDIT_KINDS, CreditEntrySchema, CreditsSchema, Events, Methods } from './index';

describe('Usage Credits', () => {
  it('a balance: a plan\'s month, bought ones, and the free plan\'s one for a computer', () => {
    const paid = { left: 612.4, level: 'ok', month: { left: 112.4, total: 500, endsAt: 1_767_225_600_000, next: 500 }, bought: 500, restricted: [] };
    expect(CreditsSchema.parse(paid)).toEqual(paid);
    const free = { left: 0.37, level: 'ok', month: null, bought: 0, restricted: [{ left: 0.37, total: 1, kinds: ['computer'] }] };
    expect(CreditsSchema.parse(free)).toEqual(free);
    expect(Events['credits.updated'].safeParse(free).success).toBe(true);
  });

  it('a history line of a kind this app doesn\'t know still reads', () => {
    expect(CREDIT_KINDS).not.toContain('search');
    expect(CreditEntrySchema.parse({ id: 'cl_1', type: 'use', credits: -0.4, at: 1, kind: 'search', botId: 'ada', botName: 'Ada' }).kind).toBe('search');
  });

  it('a page is 50 lines unless it says, and 100 at most', () => {
    expect(Methods['credits.history'].params.parse(undefined)).toEqual({ limit: 50 });
    expect(Methods['credits.history'].params.parse({ cursor: 'x' })).toEqual({ cursor: 'x', limit: 50 });
    expect(Methods['credits.history'].params.safeParse({ limit: 101 }).success).toBe(false);
  });

  it('running low and running out are a limit notice that says how many are left', () => {
    expect(BrainNoticeSchema.parse({ code: 'limit', at: 1, limit: 'credits', creditsLeft: 0 }).creditsLeft).toBe(0);
    expect(BrainNoticeSchema.safeParse({ code: 'limit', at: 1, limit: 'credits', creditsLeft: -1 }).success).toBe(false);
  });
});
