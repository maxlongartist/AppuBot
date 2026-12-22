/**
 * Settings › Usage, the pure part: reading token counts out of the agents' own logs (Claude Code, Codex, Grok, Pi and
 * Gemini CLI's session files; OpenCode's and GitHub Copilot's rows, read from their SQLite databases by usageSqlite.ts).
 * Adding them up is chat-core's (`usageSummary.ts`). `UsageService` (usage.ts) does the file reading.
 *
 * Adapted from T3 Code (MIT; see THIRD_PARTY_NOTICES.md). How each agent's log reads, and what it means for
 * the totals: Claude Code logs one line per content block, each repeating the message's
 * whole `usage`, so lines are deduplicated by message id + request id; Codex's `token_count` events carry no model
 * (it comes from the latest `turn_context`) and its `input_tokens` include the cached ones; Grok's `turn_completed`
 * updates carry a turn's usage per model with xAI's own cost; OpenCode's assistant messages and Pi's entries may carry
 * a cost of their own (zero means unknown). Gemini CLI's and Copilot's readers are AppuBot's own.
 */
import type { UsageRecord } from '@appubot/chat-core';

/** the adding up lives in chat-core (`usageSummary.ts`) and the prices in the protocol (`modelPrices.ts`), shared with the cloud brain */
export { MODEL_PRICES, PRICES_AS_OF, normalizeModel, priceOf, type ModelPrice } from '@appubot/protocol';
export {
  costOf, cacheSavingsOf, modelName, RANGE_DAYS, rangeStart, rangeBucket, bucketStarts, localDay, USAGE_CHATS, summarize, KEEP_MS,
  type UsageRecord, type AgentRecords,
} from '@appubot/chat-core';

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const obj = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
const tsOf = (v: unknown): number | undefined => {
  const t = typeof v === 'string' ? Date.parse(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(t) ? t : undefined;
};

/**
 * Whether `cwd` is inside the bots' folder. On Windows a folder is the same whatever its case, and agents log it their
 * own way (`C:\Users\…` or `c:/Users/…`), so both are compared as Windows does.
 */
export function inBotsRoot(cwd: unknown, botsRoot: string | undefined, platform: NodeJS.Platform = process.platform): boolean {
  return botPlace(cwd, botsRoot, platform).bot;
}

/** Where a request ran: in the bots' folder or not, and which bot's folder (by name) when inside one. */
export interface BotPlace { bot: boolean; dir?: string }

/** \`cwd\` against the bots' folder: inside it or not, and the name of the bot folder it is in (the first part under it). */
export function botPlace(cwd: unknown, botsRoot: string | undefined, platform: NodeJS.Platform = process.platform): BotPlace {
  if (!botsRoot || typeof cwd !== 'string') return { bot: false };
  const norm = (p: string) => {
    const s = platform === 'win32' ? p.replace(/\\/g, '/').toLowerCase() : p;
    return s.length > 1 && s.endsWith('/') ? s.slice(0, -1) : s;
  };
  const root = norm(botsRoot);
  const dir = norm(cwd);
  if (dir === root) return { bot: true };
  const prefix = root.endsWith('/') ? root : `${root}/`;
  if (!dir.startsWith(prefix)) return { bot: false };
  const name = dir.slice(prefix.length).split('/')[0];
  return name ? { bot: true, dir: name } : { bot: true };
}

/** A place passed in as a plain yes or no (a folder said only that much) or in full. */
const placeOf = (p: boolean | BotPlace): BotPlace => (typeof p === 'boolean' ? { bot: p } : p);

/* ---------------- Claude Code ---------------- */

/** Claude Code's model for local placeholders that never reached the API */
const CLAUDE_SYNTHETIC = '<synthetic>';

/** A line of a Claude Code transcript (`<config>/projects/**\/*.jsonl`): its assistant message's usage, else null. */
export function parseClaudeLine(line: string, botsRoot?: string): UsageRecord | null {
  let o: unknown;
  try { o = JSON.parse(line); } catch { return null; }
  const rec = obj(o);
  if (!rec || rec.type !== 'assistant') return null;
  const msg = obj(rec.message);
  const usage = obj(msg?.usage);
  if (!msg || !usage) return null;
  const model = typeof msg.model === 'string' ? msg.model : '';
  if (!model || model === CLAUDE_SYNTHETIC) return null;
  const ts = tsOf(rec.timestamp);
  if (ts === undefined) return null;
  const id = typeof msg.id === 'string' ? msg.id : undefined;
  const req = typeof rec.requestId === 'string' ? rec.requestId : undefined;
  const cacheWrite = num(usage.cache_creation_input_tokens);
  const split = obj(usage.cache_creation);
  const r: UsageRecord = {
    ts, model,
    input: num(usage.input_tokens),
    output: num(usage.output_tokens),
    cacheRead: num(usage.cache_read_input_tokens),
    cacheWrite,
    cacheWrite1h: Math.min(cacheWrite, num(split?.ephemeral_1h_input_tokens)),
    ...botPlace(rec.cwd, botsRoot),
    ...(typeof rec.sessionId === 'string' && rec.sessionId ? { session: rec.sessionId } : {}),
  };
  if (id || req) r.key = `claude:${id ?? ''}:${req ?? ''}`;
  return r.input + r.output + r.cacheRead + r.cacheWrite > 0 ? r : null;
}

/* ---------------- Codex ---------------- */

/** What a Codex rollout carries from line to line. */
export interface CodexState {
  model: string;
  bot: boolean;
  dir?: string;
  /** the rollout's own id (its first `session_meta`): the ACP session's */
  session?: string;
  sawMeta: boolean;
  /** the last request's counts (an older event without totals repeated as is is a re-emission) */
  lastSig?: string;
}
export const codexState = (): CodexState => ({ model: '', bot: false, sawMeta: false });

interface CodexCounts { input: number; cached: number; cacheWrite: number; output: number; total: number }
function codexCounts(v: unknown): CodexCounts | undefined {
  const u = obj(v);
  if (!u || typeof u.input_tokens !== 'number' || typeof u.output_tokens !== 'number') return undefined;
  const c = { input: num(u.input_tokens), cached: num(u.cached_input_tokens), cacheWrite: num(u.cache_write_input_tokens), output: num(u.output_tokens), total: num(u.total_tokens) };
  return c.cached + c.cacheWrite <= c.input ? c : undefined;
}

/**
 * A line of a Codex rollout (`<CODEX_HOME>/sessions/**\/*.jsonl`): a request's usage from a `token_count` event, else
 * null (`session_meta` and `turn_context` only update `state`). The key is the session's running total plus this
 * request, so the same event re-emitted, or copied into a forked session, counts once.
 */
export function parseCodexLine(line: string, state: CodexState, botsRoot?: string): UsageRecord | null {
  let o: unknown;
  try { o = JSON.parse(line); } catch { return null; }
  const rec = obj(o);
  const p = obj(rec?.payload);
  if (!rec || !p) return null;
  if (rec.type === 'session_meta') {
    // only the first: a forked session copies its parent's meta after its own
    if (!state.sawMeta) { state.sawMeta = true; const at = botPlace(p.cwd, botsRoot); state.bot = at.bot; state.dir = at.dir; if (typeof p.id === 'string' && p.id) state.session = p.id; }
    return null;
  }
  if (rec.type === 'turn_context') {
    if (typeof p.model === 'string' && p.model) state.model = p.model;
    return null;
  }
  if (p.type !== 'token_count') return null;
  const info = obj(p.info);
  const ts = tsOf(rec.timestamp);
  if (!info || ts === undefined || !state.model) return null;
  const last = codexCounts(info.last_token_usage);
  if (!last || last.input + last.output === 0) return null; // a context-size report, not a request
  const total = codexCounts(info.total_token_usage);
  const sig = `${last.input},${last.cached},${last.cacheWrite},${last.output}`;
  if (!total) {
    if (sig === state.lastSig) return null;
    state.lastSig = sig;
  }
  return {
    key: total ? `codex:${total.input},${total.cached},${total.cacheWrite},${total.output}|${sig}` : undefined,
    ts, model: state.model,
    input: last.input - last.cached - last.cacheWrite,
    output: last.output,
    cacheRead: last.cached,
    cacheWrite: last.cacheWrite,
    cacheWrite1h: 0,
    bot: state.bot,
    ...(state.dir ? { dir: state.dir } : {}),
    ...(state.session ? { session: state.session } : {}),
  };
}

/** A rollout line's `rate_limits` (a `token_count` event carries the limits of the bucket that answered), else null. */
export function codexRateLimitsOf(line: string): unknown {
  let o: unknown;
  try { o = JSON.parse(line); } catch { return null; }
  const p = obj(obj(o)?.payload);
  if (!p || p.type !== 'token_count') return null;
  const rl = obj(p.rate_limits);
  return rl && (rl.primary !== undefined || rl.limit_id !== undefined) ? rl : null;
}

/* ---------------- Grok ---------------- */

/** xAI's cost unit in Grok's logs: ticks per US dollar */
export const GROK_TICKS_PER_USD = 10_000_000_000;

interface GrokCounts { input: number; output: number; cached: number; cacheWrite: number; calls: number; ticks?: number }
function grokCounts(v: unknown): GrokCounts | undefined {
  const u = obj(v);
  if (!u) return undefined;
  const t = u.costUsdTicks;
  return {
    input: num(u.inputTokens), output: num(u.outputTokens), cached: num(u.cachedReadTokens), cacheWrite: num(u.cacheCreationTokens), calls: num(u.modelCalls),
    // zero is no cost known, like OpenCode's and Pi's
    ticks: typeof t === 'number' && Number.isFinite(t) && t > 0 ? t : undefined,
  };
}

/**
 * A line of a Grok session's `updates.jsonl` (`<GROK_HOME>/sessions/<cwd>/<session>/`): a `turn_completed` update's
 * usage, one record per model (`usage.modelUsage`; without it the turn as model `grok`), else []. `inputTokens`
 * include the cached ones, as Codex's do. The cost is xAI's own (`costUsdTicks`); a model without its own gets a share
 * of what the turn's total leaves, by tokens. A turn may span several model calls (`modelCalls`).
 */
export function parseGrokLine(line: string, place: boolean | BotPlace = false): UsageRecord[] {
  const where = placeOf(place);
  let o: unknown;
  try { o = JSON.parse(line); } catch { return []; }
  const rec = obj(o);
  const params = obj(rec?.params);
  const update = obj(params?.update);
  if (!rec || !params || !update || update.sessionUpdate !== 'turn_completed') return [];
  const usage = obj(update.usage);
  const top = grokCounts(usage);
  if (!usage || !top) return [];
  const at = obj(params._meta)?.agentTimestampMs;
  let ts = typeof at === 'number' && Number.isFinite(at) ? at : undefined;
  // the line's own stamp is in seconds
  if (ts === undefined && typeof rec.timestamp === 'number' && Number.isFinite(rec.timestamp)) ts = rec.timestamp > 1e12 ? rec.timestamp : rec.timestamp * 1000;
  if (ts === undefined) return [];
  const session = typeof params.sessionId === 'string' ? params.sessionId : '';
  // without a prompt id two turns can't be told apart, so no key
  const prompt = typeof update.prompt_id === 'string' && update.prompt_id ? update.prompt_id : undefined;
  const entries: { model: string; c: GrokCounts }[] = [];
  for (const [model, raw] of Object.entries(obj(usage.modelUsage) ?? {})) {
    const c = grokCounts(raw);
    if (model && c) entries.push({ model, c });
  }
  if (!entries.length) entries.push({ model: 'grok', c: top });
  const split = (c: GrokCounts) => {
    const input = Math.max(0, c.input - c.cached - c.cacheWrite);
    return { input, tokens: input + c.cached + c.cacheWrite + c.output };
  };
  let ticked = 0;
  let unticked = 0;
  for (const e of entries) {
    const { tokens } = split(e.c);
    if (!tokens) continue;
    if (e.c.ticks !== undefined) ticked += e.c.ticks;
    else unticked += tokens;
  }
  const left = top.ticks === undefined ? undefined : Math.max(0, top.ticks - ticked);
  const out: UsageRecord[] = [];
  for (const e of entries) {
    const { input, tokens } = split(e.c);
    if (!tokens) continue;
    const ticks = e.c.ticks ?? (left !== undefined && unticked > 0 ? (left * tokens) / unticked : undefined);
    const r: UsageRecord = {
      ts, model: e.model, input, output: e.c.output, cacheRead: e.c.cached, cacheWrite: e.c.cacheWrite, cacheWrite1h: 0, ...where,
      requests: Math.max(1, e.c.calls),
    };
    if (prompt) r.key = `grok:${session}:${prompt}:${e.model}`;
    if (ticks !== undefined) r.costUsd = ticks / GROK_TICKS_PER_USD;
    out.push(r);
  }
  return out;
}

/* ---------------- OpenCode ---------------- */

/**
 * An OpenCode assistant message: the JSON of a `message` / `session_message` row in its `opencode.db`, or a legacy
 * `storage/message/**\/<id>.json` file, else null. `row` has what the row says beside it (id, `time_created`, the
 * session's folder). Reasoning tokens are billed as output, so they're added to it. A positive `cost` is OpenCode's
 * own figure (it writes zero for unknown rates and subscriptions).
 */
export function parseOpenCodeMessage(source: string, botsRoot?: string, row: { id?: string; created?: number; cwd?: string } = {}): UsageRecord | null {
  let o: unknown;
  try { o = JSON.parse(source); } catch { return null; }
  const m = obj(o);
  if (!m || (m.role !== undefined && m.role !== 'assistant')) return null;
  const tokens = obj(m.tokens);
  const cache = obj(tokens?.cache);
  const ref = obj(m.model);
  const text = (v: unknown): string => (typeof v === 'string' ? v : '');
  const model = text(ref?.id) || text(ref?.modelID) || text(m.modelID);
  const created = obj(m.time)?.created ?? row.created;
  if (!tokens || !model || typeof created !== 'number' || !Number.isFinite(created)) return null;
  const r: UsageRecord = {
    ts: created, model,
    input: num(tokens.input),
    output: num(tokens.output) + num(tokens.reasoning),
    cacheRead: num(cache?.read),
    cacheWrite: num(cache?.write),
    cacheWrite1h: 0,
    ...botPlace(text(obj(m.path)?.cwd) || row.cwd, botsRoot),
  };
  if (r.input + r.output + r.cacheRead + r.cacheWrite === 0) return null;
  const id = row.id || text(m.id);
  if (id) r.key = `opencode:${id}`;
  if (typeof m.cost === 'number' && Number.isFinite(m.cost) && m.cost > 0) r.costUsd = m.cost;
  return r;
}

/* ---------------- Pi ---------------- */

/** What a Pi session file carries from line to line. */
export interface PiState { sessionId: string; bot: boolean; dir?: string }
export const piState = (): PiState => ({ sessionId: '', bot: false });

/** Pi's usage that belongs to no model (tool results, compactions, branch summaries) */
export const PI_OTHER_MODEL = 'Tools and summaries';

/**
 * A line of a Pi session (`<PI_CODING_AGENT_DIR>/sessions/**\/*.jsonl`): the usage of an assistant message, a tool
 * result, a `usage` entry, a compaction or a branch summary, else null (the `session` header only updates `state`).
 * Pi's input and cache counts are already apart. A positive `usage.cost.total` is Pi's own figure. Forks keep entry ids
 * and times, so the key is id + time + model.
 */
export function parsePiLine(line: string, state: PiState, botsRoot?: string): UsageRecord | null {
  let o: unknown;
  try { o = JSON.parse(line); } catch { return null; }
  const e = obj(o);
  if (!e) return null;
  if (e.type === 'session') {
    if (typeof e.id === 'string') state.sessionId = e.id;
    const at = botPlace(e.cwd, botsRoot);
    state.bot = at.bot;
    state.dir = at.dir;
    return null;
  }
  if (typeof e.id !== 'string' || !e.id || typeof e.timestamp !== 'string') return null;
  let src: Record<string, unknown> | undefined;
  if (e.type === 'message') {
    src = obj(e.message);
    if (src?.role !== 'assistant' && src?.role !== 'toolResult') return null;
  } else if (e.type === 'usage' || e.type === 'compaction' || e.type === 'branch_summary') {
    src = e;
  }
  const usage = obj(src?.usage);
  const ts = tsOf(e.timestamp);
  if (!src || !usage || ts === undefined) return null;
  const str = (v: unknown): string => (typeof v === 'string' ? v : '');
  // only assistant messages and `usage` entries name their model
  const named = src.role !== 'toolResult' && e.type !== 'compaction' && e.type !== 'branch_summary';
  const id = str(src.responseModel) || str(src.model);
  const model = named && str(src.provider) && id ? `${str(src.provider)}/${id}` : PI_OTHER_MODEL;
  const cost = obj(usage.cost)?.total;
  const r: UsageRecord = {
    key: JSON.stringify(['pi', e.id, e.timestamp, model]),
    ts, model,
    input: num(usage.input),
    output: num(usage.output),
    cacheRead: num(usage.cacheRead),
    cacheWrite: num(usage.cacheWrite),
    cacheWrite1h: 0,
    bot: state.bot,
    ...(state.dir ? { dir: state.dir } : {}),
  };
  if (typeof cost === 'number' && Number.isFinite(cost) && cost > 0) r.costUsd = cost;
  return r.input + r.output + r.cacheRead + r.cacheWrite > 0 || r.costUsd ? r : null;
}

/* ---------------- Gemini CLI ---------------- */

/**
 * A Gemini CLI chat message (`~/.gemini/tmp/<project>/chats/`: a `session-*.json` file's `messages`, or a line of a
 * `session-*.jsonl` file, which appends a message again whole when it changes): a `gemini` reply's `tokens`, else
 * null. They are Gemini's usage metadata as is: `input` (the prompt) includes `cached`, `thoughts` are billed as output
 * and `tool` (tool-use prompt) as input. Message ids are random UUIDs, so a copied message counts once.
 */
export function parseGeminiMessage(v: unknown, place: boolean | BotPlace = false): UsageRecord | null {
  const m = obj(v);
  if (!m || m.type !== 'gemini') return null;
  const t = obj(m.tokens);
  const ts = tsOf(m.timestamp);
  if (!t || typeof m.model !== 'string' || !m.model || ts === undefined) return null;
  const prompt = num(t.input);
  const cached = Math.min(num(t.cached), prompt);
  const r: UsageRecord = {
    ts, model: m.model,
    input: prompt - cached + num(t.tool),
    output: num(t.output) + num(t.thoughts),
    cacheRead: cached,
    cacheWrite: 0,
    cacheWrite1h: 0,
    ...placeOf(place),
  };
  if (typeof m.id === 'string' && m.id) r.key = `gemini:${m.id}`;
  return r.input + r.output + r.cacheRead > 0 ? r : null;
}

/** a Gemini CLI `.jsonl` chat line (patches, rewinds and metadata lines are never usage) */
export function parseGeminiLine(line: string, place: boolean | BotPlace = false): UsageRecord | null {
  try { return parseGeminiMessage(JSON.parse(line), place); } catch { return null; }
}

/** a whole Gemini CLI `.json` chat file */
export function parseGeminiFile(text: string, place: boolean | BotPlace = false): UsageRecord[] {
  let o: unknown;
  try { o = JSON.parse(text); } catch { return []; }
  const messages = obj(o)?.messages;
  if (!Array.isArray(messages)) return [];
  return messages.map((m) => parseGeminiMessage(m, place)).filter((r): r is UsageRecord => !!r);
}

/* ---------------- GitHub Copilot ---------------- */

/** A row of Copilot CLI's `assistant_usage_events` table (`~/.copilot/session-store.db`), with its session's folder. */
export interface CopilotUsageRow {
  id: unknown;
  model: unknown;
  input_tokens: unknown;
  output_tokens: unknown;
  cache_read_tokens: unknown;
  cache_write_tokens: unknown;
  token_details_json?: unknown;
  created_at: unknown;
  cwd?: unknown;
}

/**
 * One Copilot model request, else null. `input_tokens` include the cache's, as OpenAI's do; the uncached part is the
 * row's own `token_details_json` "input" count when it has one. Copilot bills premium requests, not tokens, so the
 * cost is an estimate at the model's API price like every other.
 */
export function parseCopilotRow(row: CopilotUsageRow, botsRoot?: string): UsageRecord | null {
  // the column's default is SQLite's datetime('now'): UTC without a zone
  const at = row.created_at;
  const ts = tsOf(typeof at === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(at) ? `${at.replace(' ', 'T')}Z` : at);
  if (typeof row.model !== 'string' || !row.model || ts === undefined) return null;
  const cacheRead = num(row.cache_read_tokens);
  const cacheWrite = num(row.cache_write_tokens);
  let input = Math.max(0, num(row.input_tokens) - cacheRead - cacheWrite);
  if (typeof row.token_details_json === 'string') {
    try {
      const details: unknown = JSON.parse(row.token_details_json);
      const own = Array.isArray(details) ? details.map(obj).find((d) => d?.tokenType === 'input') : undefined;
      if (own && typeof own.tokenCount === 'number') input = num(own.tokenCount);
    } catch { /* keep the subtraction */ }
  }
  const r: UsageRecord = {
    ts, model: row.model, input, output: num(row.output_tokens), cacheRead, cacheWrite, cacheWrite1h: 0,
    ...botPlace(row.cwd, botsRoot),
  };
  if (typeof row.id === 'string' || typeof row.id === 'number') r.key = `copilot:${row.id}`;
  return r.input + r.output + r.cacheRead + r.cacheWrite > 0 ? r : null;
}
