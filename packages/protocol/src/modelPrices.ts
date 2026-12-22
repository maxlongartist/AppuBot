/**
 * Public pay-as-you-go API prices per model, and a model id as the table keys it: what Settings › Usage estimates a
 * computer's agents' spend with (`usageLogs.ts`), and what a cloud turn on the person's own key is priced at.
 */

/** USD per million tokens. `cacheWrite`: a 5-minute cache write (Claude's 1-hour ones cost twice the input price). */
export interface ModelPrice { input: number; output: number; cacheRead: number; cacheWrite: number }

/** the day the prices below were last checked */
export const PRICES_AS_OF = '2026-10-28';

const claude = (input: number, output: number, cacheRead = input / 10): ModelPrice => ({ input, output, cacheRead, cacheWrite: input * 1.25 });
const openai = (input: number, cacheRead: number, output: number): ModelPrice => ({ input, output, cacheRead, cacheWrite: input });
/** Google's and xAI's have the same shape: no separate cache-write price (none of their agents logs cache writes) */
const google = openai;
const xai = openai;

/**
 * Estimates only: public pay-as-you-go API prices (standard tier, short context; no batch, fast or priority rates,
 * no long-context surcharges), checked on 2026-10-28. Anthropic's from its model docs (cache reads 0.1x input unless
 * noted, 5-minute cache writes 1.25x, 1-hour 2x); OpenAI's from developers.openai.com/api/docs/pricing (its cache
 * writes cost the input price); Google's from ai.google.dev/gemini-api/docs/pricing (paid tier, prompts up to 200K);
 * xAI's from docs.x.ai/docs/models (prompts under 200K; Grok Build's own models aren't listed there, Grok logs their
 * cost itself). Someone on a plan pays the plan, not this. A model missing here counts its tokens with no cost, unless
 * its agent logged a cost of its own (`UsageRecord.costUsd`, taken over this table); add it when a new one ships.
 */
export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = {
  'claude-fable-5-1': claude(10, 50, 0.25),
  'claude-mythos-5-1': claude(10, 50, 0.25),
  'claude-fable-5': claude(10, 50),
  'claude-opus-5-5': claude(4, 20, 0.2),
  'claude-opus-5': claude(5, 25),
  'claude-opus-4-8': claude(5, 25),
  'claude-opus-4-7': claude(5, 25),
  'claude-opus-4-6': claude(5, 25),
  'claude-opus-4-5': claude(5, 25),
  'claude-opus-4-1': claude(15, 75),
  'claude-opus-4': claude(15, 75),
  'claude-sonnet-5-5': claude(2, 10),
  'claude-sonnet-5': claude(2, 10),
  'claude-sonnet-4-6': claude(3, 15),
  'claude-sonnet-4-5': claude(3, 15),
  'claude-sonnet-4': claude(3, 15),
  // its prompts over 100K tokens cost 5x; not told apart here
  'claude-haiku-5-5': claude(0.1, 0.5),
  'claude-haiku-4-5': claude(1, 5),
  'gpt-6-astra': openai(10, 1, 50),
  'gpt-6.1-sol': openai(2, 0.1, 10),
  'gpt-6.1-terra': openai(1, 0.05, 5),
  'gpt-6-sol': openai(2, 0.2, 10),
  'gpt-6-luna': openai(0.1, 0.01, 0.5),
  'gpt-5.6-sol': openai(4, 0.4, 20),
  'gpt-5.6-terra': openai(2, 0.2, 12),
  'gpt-5.6-luna': openai(0.2, 0.02, 1.2),
  'gpt-5.5': openai(5, 0.5, 30),
  'gpt-5.4': openai(2.5, 0.25, 15),
  'gpt-5.4-mini': openai(0.75, 0.075, 4.5),
  'gpt-5.4-nano': openai(0.2, 0.02, 1.25),
  'gpt-5.3-codex': openai(1.75, 0.175, 14),
  'gpt-5.2': openai(1.75, 0.175, 14),
  'gpt-5.1': openai(1.25, 0.125, 10),
  'gpt-5': openai(1.25, 0.125, 10),
  'gpt-5-mini': openai(0.25, 0.025, 2),
  'gpt-5-nano': openai(0.05, 0.005, 0.4),
  'gemini-3.1-pro-preview': google(2, 0.2, 12),
  'gemini-3-flash-preview': google(0.5, 0.05, 3),
  'gemini-3.1-flash-lite': google(0.25, 0.025, 1.5),
  'gemini-2.5-pro': google(1.25, 0.125, 10),
  'gemini-2.5-flash': google(0.3, 0.03, 2.5),
  'grok-4.7': xai(2, 0.5, 6),
  'grok-4.6': xai(2, 0.5, 6),
  'grok-4.5': xai(2, 0.3, 6),
  'grok-4.3': xai(1.25, 0.2, 2.5),
};

/** Amazon Bedrock's ids, as OpenCode logs them: `[region.]vendor.model[-v1[:0]]` */
const BEDROCK_ID = /^(?:(?:us|eu|au|apac|jp|global)\.)?(?:anthropic|openai|xai|google|meta|mistral|moonshotai|zai|deepseek|qwen|amazon)\.(.+)$/;

/**
 * A logged model id as the table keys it: lower case, no `provider/` prefix, `[1m]` variant, Bedrock region/vendor
 * prefix and version, or date suffix.
 */
export function normalizeModel(model: string): string {
  let m = model.trim().toLowerCase();
  const slash = m.lastIndexOf('/');
  if (slash >= 0) m = m.slice(slash + 1);
  const bracket = m.indexOf('[');
  if (bracket >= 0) m = m.slice(0, bracket);
  const bedrock = BEDROCK_ID.exec(m);
  if (bedrock) m = bedrock[1]!.replace(/-v\d+(?::\d+)?$|-\d+:\d+$/, '');
  return m.replace(/-20\d{6}$/, '');
}

export function priceOf(model: string, table: Readonly<Record<string, ModelPrice>> = MODEL_PRICES): ModelPrice | undefined {
  return table[normalizeModel(model)];
}

/** a call's cost in USD from the table, given its token counts (`input` uncached); undefined for a model with no price */
export function tokensCostUsd(model: string, t: { input: number; output: number; cacheRead?: number; cacheWrite?: number }, table: Readonly<Record<string, ModelPrice>> = MODEL_PRICES): number | undefined {
  const p = priceOf(model, table);
  if (!p) return undefined;
  return (t.input * p.input + t.output * p.output + (t.cacheRead ?? 0) * p.cacheRead + (t.cacheWrite ?? 0) * p.cacheWrite) / 1e6;
}
