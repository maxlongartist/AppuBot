import { describe, expect, it } from 'vitest';
import { bucketStarts, localDay, rangeStart, summarize, type UsageRecord } from './usageSummary';

const rec = (ts: number, more: Partial<UsageRecord> = {}): UsageRecord => ({ ts, model: 'claude-opus-4-8', input: 100, output: 50, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0, bot: true, dir: 'ada', ...more });

describe('usage counted on a person’s wall clock', () => {
  // 22 Dec 2026 01:00 UTC is 06:30 in Kolkata and 20:00 on 21 Dec in New York
  const now = Date.UTC(2026, 11, 22, 1, 0);

  it('starts a range at the zone’s own midnight, half-hour zones included', () => {
    expect(rangeStart('today', now, 'Asia/Kolkata')).toBe(Date.UTC(2026, 11, 21, 18, 30));
    expect(rangeStart('today', now, 'America/New_York')).toBe(Date.UTC(2026, 11, 21, 5, 0));
    expect(rangeStart('7d', now, 'UTC')).toBe(Date.UTC(2026, 11, 16));
  });

  it('cuts hours, days, Mondays and months in the zone', () => {
    const hours = bucketStarts('today', now, 'Asia/Kolkata');
    expect(hours).toHaveLength(24);
    expect(hours[1]! - hours[0]!).toBe(3_600_000);
    const days = bucketStarts('7d', now, 'America/New_York');
    expect(days).toHaveLength(7);
    expect(days.at(-1)).toBe(Date.UTC(2026, 11, 21, 5, 0));
    const weeks = bucketStarts('90d', now, 'UTC');
    expect(new Date(weeks[1]!).getUTCDay()).toBe(1);
    expect(weeks.slice(2).every((w, i) => w - weeks[i + 1]! === 7 * 86_400_000)).toBe(true);
    const months = bucketStarts('1y', now, 'UTC');
    expect(months.slice(1).map((m) => new Date(m).getUTCDate())).toEqual(Array(months.length - 1).fill(1));
    expect(months).toHaveLength(13);
  });

  it('adds a day’s records to the zone’s day', () => {
    // 20:00 UTC on 21 Dec is already the 22nd in Kolkata
    const late = Date.UTC(2026, 11, 21, 20, 0);
    expect(localDay(late, 'Asia/Kolkata')).toBe('2026-12-22');
    const s = summarize([{ id: 'appubot-ai', name: 'AppuBot AI', records: [rec(late), rec(Date.UTC(2026, 11, 20, 12))] }], '7d', now, undefined, 'all', undefined, undefined, undefined, 'Asia/Kolkata');
    expect(s.days?.map((d) => d.date)).toEqual(['2026-12-20', '2026-12-22']);
    expect(s.totals.requests).toBe(2);
    expect(s.bots?.[0]).toMatchObject({ dir: 'ada', tokens: 300 });
  });
});
