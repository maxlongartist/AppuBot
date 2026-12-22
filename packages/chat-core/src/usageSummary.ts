/**
 * Usage, added up: one model request as a record (`UsageRecord`), its cost from the protocol's price table
 * (`modelPrices.ts`), model names, and the sum of a range by hour, day, week or month, model, agent, bot and chat
 * (`summarize`, the `usage.summary` answer). A computer reads its records out of its agents' own logs (desktop
 * `usageLogs.ts`); the cloud brain keeps its own. `zone`: the wall clock the days and hours are counted on (absent:
 * this machine's).
 *
 * Adapted from T3 Code (MIT; see THIRD_PARTY_NOTICES.md).
 */
import { MODEL_PRICES, PRICES_AS_OF, normalizeModel, priceOf, USAGE_WORKFLOWS_DIR, type UsageAgentRow, type UsageBucket, type UsageModelRow, type UsageRange, type UsageScope, type UsageSummary, type UsageTotals } from '@appubot/protocol';

/** One model request, as read from a log. */
export interface UsageRecord {
  /** dedupe key across every file (absent: never a duplicate) */
  key?: string;
  ts: number;
  model: string;
  /** uncached input */
  input: number;
  output: number;
  cacheRead: number;
  /** all cache writes; `cacheWrite1h` of them at the 1-hour price */
  cacheWrite: number;
  cacheWrite1h: number;
  /** it ran in a bot's folder */
  bot: boolean;
  /** that folder's name (\`Bot.workspace\`'s last part), when it ran inside one bot's own */
  dir?: string;
  /** what the agent itself says it cost, USD (taken over the price table) */
  costUsd?: number;
  /** model calls it stands for (Grok logs a whole turn at once); 1 when absent */
  requests?: number;
  /** the agent's session it ran in (Claude Code's `sessionId`, a Codex rollout's id): a chat's, when AppuBot started it */
  session?: string;
}

/* ---------------- prices ---------------- */

/** a request's cost in USD: the agent's own figure, else estimated from the table (0 for a model with no price) */
export function costOf(r: Pick<UsageRecord, 'model' | 'input' | 'output' | 'cacheRead' | 'cacheWrite' | 'cacheWrite1h' | 'costUsd'>, table = MODEL_PRICES): number {
  if (r.costUsd !== undefined) return r.costUsd;
  const p = priceOf(r.model, table);
  if (!p) return 0;
  const write5m = r.cacheWrite - r.cacheWrite1h;
  return (r.input * p.input + r.output * p.output + r.cacheRead * p.cacheRead + write5m * p.cacheWrite + r.cacheWrite1h * p.input * 2) / 1e6;
}

/** what its cache reads saved against the full input price, USD */
export function cacheSavingsOf(r: Pick<UsageRecord, 'model' | 'cacheRead'>, table = MODEL_PRICES): number {
  const p = priceOf(r.model, table);
  return p ? (r.cacheRead * Math.max(0, p.input - p.cacheRead)) / 1e6 : 0;
}

const words = (rest: string): string => rest.split('-').filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/** "Claude Opus 4.5", "GPT-5.6 Luna", "Gemini 3.1 Pro Preview", "Grok 4.7 Build", or the id without its provider */
export function modelName(model: string): string {
  const m = normalizeModel(model);
  const c = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?$/.exec(m);
  if (c) return `Claude ${c[1]!.charAt(0).toUpperCase()}${c[1]!.slice(1)} ${c[2]}${c[3] ? `.${c[3]}` : ''}`;
  const g = /^gpt-([\d.]+)((?:-[a-z0-9]+)*)$/.exec(m);
  if (g) {
    const rest = words(g[2]!);
    return `GPT-${g[1]}${rest ? ` ${rest}` : ''}`;
  }
  const f = /^(gemini|grok)-([\d.]+)((?:-[a-z0-9]+)*)$/.exec(m);
  if (f) {
    const rest = words(f[3]!);
    return `${words(f[1]!)} ${f[2]}${rest ? ` ${rest}` : ''}`;
  }
  // an id in lower case as the table keys it; one with capitals (Pi's "Tools and summaries") as it was written
  const bare = model.slice(model.lastIndexOf('/') + 1);
  return bare === bare.toLowerCase() ? m : bare;
}

/* ---------------- adding up ---------------- */

const DAY_MS = 86_400_000;

/** a wall clock: the computer's own (no zone), or an IANA zone's (a server adding up for a person) */
interface Wall { y: number; mo: number; d: number; h: number; mi: number; dow: number }
function wallOf(ts: number, zone?: string): Wall {
  if (!zone) { const x = new Date(ts); return { y: x.getFullYear(), mo: x.getMonth(), d: x.getDate(), h: x.getHours(), mi: x.getMinutes(), dow: x.getDay() }; }
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' })
    .formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return { y: Number(p.year), mo: Number(p.month) - 1, d: Number(p.day), h: Number(p.hour) % 24, mi: Number(p.minute), dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday!) };
}
/** the moment a wall clock reads this (month and day may run over, as `new Date(y, m, d, h)` takes them) */
function wallAt(y: number, mo: number, d: number, h = 0, zone?: string): number {
  if (!zone) return new Date(y, mo, d, h).getTime();
  const want = Date.UTC(y, mo, d, h);
  const offset = (ts: number) => { const w = wallOf(ts, zone); return Date.UTC(w.y, w.mo, w.d, w.h, w.mi) - Math.floor(ts / 60_000) * 60_000; };
  let ts = want - offset(want);
  ts = want - offset(ts);
  return ts;
}

/** local midnight `daysBack` days before the day of `now` (DST-safe: built from the calendar, not by subtracting ms) */
function localMidnight(now: number, daysBack = 0, zone?: string): number {
  const d = wallOf(now, zone);
  return wallAt(d.y, d.mo, d.d - daysBack, 0, zone);
}

/** how many calendar days a range covers, today included */
export const RANGE_DAYS: Readonly<Record<UsageRange, number>> = { today: 1, '7d': 7, '30d': 30, '90d': 90, '1y': 365 };

/** where a range starts: the local midnight of its first day */
export function rangeStart(range: UsageRange, now: number, zone?: string): number {
  return localMidnight(now, RANGE_DAYS[range] - 1, zone);
}

/** how a range is cut into bars: by the hour (today), day (up to 45 days), week (up to 120) or month */
export function rangeBucket(range: UsageRange): UsageSummary['bucket'] {
  const days = RANGE_DAYS[range];
  return range === 'today' ? 'hour' : days <= 45 ? 'day' : days <= 120 ? 'week' : 'month';
}

/** the starts of the range's bars, oldest first: the range's own start, then each hour, day, Monday or 1st after it */
export function bucketStarts(range: UsageRange, now: number, zone?: string): number[] {
  const from = rangeStart(range, now, zone);
  const d = wallOf(from, zone);
  const out: number[] = [];
  const bucket = rangeBucket(range);
  if (bucket === 'hour') {
    for (let h = 0; h < 24; h++) out.push(wallAt(d.y, d.mo, d.d, h, zone));
  } else if (bucket === 'day') {
    for (let i = RANGE_DAYS[range] - 1; i >= 0; i--) out.push(localMidnight(now, i, zone));
  } else if (bucket === 'week') {
    out.push(from);
    // the Monday after the first day (getDay: Sunday is 0)
    const monday = d.d + (((8 - d.dow) % 7) || 7);
    for (let k = 0; ; k++) { const next = wallAt(d.y, d.mo, monday + 7 * k, 0, zone); if (next > now) break; out.push(next); }
  } else {
    out.push(from);
    for (let k = 1; ; k++) { const next = wallAt(d.y, d.mo + k, 1, 0, zone); if (next > now) break; out.push(next); }
  }
  return out;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');
/** a moment's local day as YYYY-MM-DD */
export const localDay = (ts: number, zone?: string): string => { const d = wallOf(ts, zone); return `${d.y}-${pad2(d.mo + 1)}-${pad2(d.d)}`; };

const zero = (): UsageTotals => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, tokens: 0, costUsd: 0, cacheSavingsUsd: 0, unpricedTokens: 0, requests: 0 });

function add(t: UsageTotals, r: UsageRecord, cost: number, savings: number, priced: boolean): void {
  const tokens = r.input + r.output + r.cacheRead + r.cacheWrite;
  t.input += r.input; t.output += r.output; t.cacheRead += r.cacheRead; t.cacheWrite += r.cacheWrite; t.tokens += tokens;
  t.costUsd += cost; t.cacheSavingsUsd += savings; t.requests += r.requests ?? 1;
  if (!priced) t.unpricedTokens += tokens;
}

const byCost = (a: UsageTotals, b: UsageTotals): number => b.costUsd - a.costUsd || b.tokens - a.tokens;

/** One agent's records (a provider id and its name for people). */
export interface AgentRecords { id: string; name: string; records: Iterable<UsageRecord> }

/** how many chats a summary lists, most cost first */
export const USAGE_CHATS = 20;

/**
 * Adds up the records inside the range; each dedupe key counts once over all agents. `chats`: which chat each agent
 * session ran for (the session index, usage.ts), so a record of a known session counts for its chat too. `workflows`:
 * the chats of workflow steps, whose records count for the Workflows row (`USAGE_WORKFLOWS_DIR`) instead of the bot's.
 */
export function summarize(agents: AgentRecords[], range: UsageRange, now: number, table = MODEL_PRICES, scope: UsageScope = 'all', chats?: ReadonlyMap<string, string>, bot?: string, workflows?: ReadonlySet<string>, zone?: string): UsageSummary {
  const dirOf = (r: UsageRecord): string | undefined => {
    const threadId = r.session && workflows?.size ? chats?.get(r.session) : undefined;
    return threadId && workflows!.has(threadId) ? USAGE_WORKFLOWS_DIR : r.dir;
  };
  const from = rangeStart(range, now, zone);
  const perDay = new Map<string, { date: string; tokens: number; costUsd: number; cacheRead: number }>();
  const sessions = new Set<string>();
  let loose = 0;
  let since: number | undefined;
  const starts = bucketStarts(range, now, zone);
  const series: UsageBucket[] = starts.map((start) => ({ start, tokens: 0, costUsd: 0, cacheRead: 0 }));
  const totals = zero();
  const byBots = { tokens: 0, costUsd: 0 };
  const perBot = new Map<string, { dir: string; tokens: number; costUsd: number; series: number[]; cacheRead: number; output: number }>();
  const perChat = new Map<string, { threadId: string; tokens: number; costUsd: number; last: number; cacheRead: number; output: number }>();
  const models = new Map<string, UsageModelRow>();
  const agentRows: UsageAgentRow[] = [];
  const agentSeries: { id: string; tokens: number[]; costUsd: number[]; cacheRead: number[] }[] = [];
  const seen = new Set<string>();
  for (const a of agents) {
    const row: UsageAgentRow = { id: a.id, name: a.name, ...zero() };
    const own = { id: a.id, tokens: starts.map(() => 0), costUsd: starts.map(() => 0), cacheRead: starts.map(() => 0) };
    for (const r of a.records) {
      if (r.ts <= now && (since === undefined || r.ts < since) && (scope !== 'bots' || r.bot) && (bot === undefined || dirOf(r) === bot)) since = r.ts;
      if (r.ts < from || r.ts > now) continue;
      if (r.key) {
        if (seen.has(r.key)) continue;
        seen.add(r.key);
      }
      // after the key, so a copy logged twice counts as the first one did, as with everything
      if (scope === 'bots' && !r.bot) continue;
      const dir = r.bot ? dirOf(r) : undefined;
      if (bot !== undefined && dir !== bot) continue;
      const priced = r.costUsd !== undefined || priceOf(r.model, table) !== undefined;
      const cost = costOf(r, table);
      const savings = cacheSavingsOf(r, table);
      const tokens = r.input + r.output + r.cacheRead + r.cacheWrite;
      add(totals, r, cost, savings, priced);
      add(row, r, cost, savings, priced);
      const id = normalizeModel(r.model);
      let m = models.get(id);
      if (!m) models.set(id, (m = { model: id, name: modelName(r.model), priced, ...zero() }));
      // some of a model's requests may carry their agent's cost and others not
      else if (priced) m.priced = true;
      add(m, r, cost, savings, priced);
      if (r.bot) { byBots.tokens += tokens; byBots.costUsd += cost; }
      // the last bucket that starts at or before it
      let i = starts.length - 1;
      while (i > 0 && starts[i]! > r.ts) i--;
      const b = series[i]!;
      b.tokens += tokens; b.costUsd += cost; b.cacheRead! += r.cacheRead;
      own.tokens[i]! += tokens; own.costUsd[i]! += cost; own.cacheRead[i]! += r.cacheRead;
      const date = localDay(r.ts, zone);
      let day = perDay.get(date);
      if (!day) perDay.set(date, (day = { date, tokens: 0, costUsd: 0, cacheRead: 0 }));
      day.tokens += tokens; day.costUsd += cost; day.cacheRead += r.cacheRead;
      if (r.session) sessions.add(`${a.id}:${r.session}`); else loose++;
      if (dir) {
        let row = perBot.get(dir);
        if (!row) perBot.set(dir, (row = { dir, tokens: 0, costUsd: 0, series: starts.map(() => 0), cacheRead: 0, output: 0 }));
        row.tokens += tokens; row.costUsd += cost; row.series[i]! += tokens; row.cacheRead += r.cacheRead; row.output += r.output;
      }
      const threadId = r.session ? chats?.get(r.session) : undefined;
      if (threadId) {
        let c = perChat.get(threadId);
        if (!c) perChat.set(threadId, (c = { threadId, tokens: 0, costUsd: 0, last: r.ts, cacheRead: 0, output: 0 }));
        c.tokens += tokens; c.costUsd += cost; c.last = Math.max(c.last, r.ts); c.cacheRead += r.cacheRead; c.output += r.output;
      }
    }
    if (row.requests) { agentRows.push(row); agentSeries.push(own); }
  }
  return {
    range, scope, from, to: now, totals, byBots,
    bucket: rangeBucket(range),
    series,
    models: [...models.values()].sort(byCost),
    agents: agentRows.sort(byCost),
    agentSeries,
    bots: [...perBot.values()].sort((x, y) => y.tokens - x.tokens),
    ...(chats ? { chats: [...perChat.values()].sort((x, y) => (y.costUsd - x.costUsd) || (y.tokens - x.tokens)).slice(0, USAGE_CHATS) } : {}),
    sources: agents.map((a) => ({ id: a.id, name: a.name })),
    pricesAsOf: PRICES_AS_OF,
    days: [...perDay.values()].sort((x, y) => (x.date < y.date ? -1 : 1)),
    sessions: sessions.size + loose,
    ...(since !== undefined ? { since } : {}),
    ...(bot !== undefined ? { bot } : {}),
  };
}

/** how far back a log is worth reading: the longest range plus a day's slack */
export const KEEP_MS = 366 * DAY_MS;
