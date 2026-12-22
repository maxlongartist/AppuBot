/**
 * OpenAI Chat Completions (`POST /chat/completions`, streamed): what most providers and gateways speak. Tool calls
 * arrive in pieces by index and are given whole at the end; `reasoning_content` / `reasoning` deltas (DeepSeek,
 * OpenRouter, vLLM…) come out as reasoning.
 */
import { cutOff, postJson } from '../http';
import { jsonData, readSse } from '../sse';
import type { CallOptions, Connection, FinishReason, ImagePart, Message, ModelEvent, ModelRequest } from '../types';

function chatMessages(req: ModelRequest, replay: boolean): unknown[] {
  const out: unknown[] = [];
  if (req.system) out.push({ role: 'system', content: req.system });
  // a tool's answer is text alone here: the pictures of a run of answers follow it as the person's
  let pictures: ImagePart[] = [];
  const show = () => { if (pictures.length) out.push({ role: 'user', content: [{ type: 'text', text: 'The pictures the tools above gave:' }, ...pictures.map(imageUrl)] }); pictures = []; };
  for (const m of req.messages) {
    if (m.role !== 'tool') show();
    else if (typeof m.content !== 'string') pictures.push(...m.content.filter((p) => p.type === 'image'));
    out.push(...chatMessage(m, replay));
  }
  show();
  return out;
}

const imageUrl = (p: ImagePart) => ({ type: 'image_url', image_url: { url: `data:${p.mediaType};base64,${p.data}` } });

function chatMessage(m: Message, replay: boolean): unknown[] {
  if (m.role === 'tool') return [{ role: 'tool', tool_call_id: m.toolCallId, content: typeof m.content === 'string' ? m.content : m.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n') || '(a picture, below)' }];
  if (m.role === 'user') {
    if (typeof m.content === 'string') return [{ role: 'user', content: m.content }];
    return [{ role: 'user', content: m.content.map((p) => (p.type === 'text' ? { type: 'text', text: p.text } : imageUrl(p))) }];
  }
  if (typeof m.content === 'string') return [{ role: 'assistant', content: m.content }];
  const text = m.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('');
  const calls = m.content.flatMap((p) => (p.type === 'tool-call' ? [{ id: p.id, type: 'function', function: { name: p.name, arguments: JSON.stringify(p.input ?? {}) } }] : []));
  const thought = replay && calls.length ? m.content.flatMap((p) => (p.type === 'reasoning' ? [p.text] : [])).join('\n') : '';
  return [{ role: 'assistant', content: text || null, ...(thought ? { reasoning_content: thought } : {}), ...(calls.length ? { tool_calls: calls } : {}) }];
}

export function chatBody(req: ModelRequest, o: { replayReasoning?: boolean } = {}): Record<string, unknown> {
  return {
    model: req.model,
    messages: chatMessages(req, !!o.replayReasoning),
    stream: true,
    stream_options: { include_usage: true },
    ...(req.maxTokens ? { max_tokens: req.maxTokens } : {}),
    ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
    ...(req.tools?.length ? { tools: req.tools.map((t) => ({ type: 'function', function: { name: t.name, ...(t.description ? { description: t.description } : {}), parameters: t.parameters } })) } : {}),
    ...req.extra,
  };
}

const FINISH: Record<string, FinishReason> = { stop: 'stop', length: 'length', tool_calls: 'tool-calls', function_call: 'tool-calls', content_filter: 'content-filter' };

export function parseArgs(text: string): unknown {
  if (!text.trim()) return {};
  try { return JSON.parse(text); } catch { return text; }
}

interface ChatChunk {
  choices?: { delta?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string | null }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } | null;
  error?: { message?: string };
}

export async function* streamChat(c: Connection, req: ModelRequest, o: CallOptions = {}): AsyncGenerator<ModelEvent> {
  const res = await postJson(c, 'chat/completions', chatBody(req, c), o);
  const calls = new Map<number, { id: string; name: string; args: string }>();
  let finish: FinishReason | undefined;
  let whole = false;
  for await (const e of readSse(res.body!, o.signal)) {
    if (e.data === '[DONE]') { whole = true; break; }
    const j = jsonData<ChatChunk>(e);
    if (!j) continue;
    if (j.error?.message) throw new Error(j.error.message);
    for (const ch of j.choices ?? []) {
      const d = ch.delta;
      const reasoning = d?.reasoning_content ?? d?.reasoning;
      if (reasoning) yield { type: 'reasoning', text: reasoning };
      if (d?.content) yield { type: 'text', text: d.content };
      for (const tc of d?.tool_calls ?? []) {
        const i = tc.index ?? calls.size;
        const cur = calls.get(i) ?? { id: '', name: '', args: '' };
        if (tc.id) cur.id = tc.id;
        if (tc.function?.name) cur.name += tc.function.name;
        if (tc.function?.arguments) cur.args += tc.function.arguments;
        calls.set(i, cur);
      }
      if (ch.finish_reason) finish = FINISH[ch.finish_reason] ?? 'other';
    }
    if (j.usage) {
      const cached = j.usage.prompt_tokens_details?.cached_tokens;
      yield { type: 'usage', usage: { inputTokens: j.usage.prompt_tokens ?? 0, outputTokens: j.usage.completion_tokens ?? 0, ...(cached ? { cachedTokens: cached } : {}) } };
    }
  }
  if (!whole && !finish) throw cutOff();
  for (const [i, call] of [...calls.entries()].sort((a, b) => a[0] - b[0])) {
    yield { type: 'tool-call', id: call.id || `call_${i}`, name: call.name, input: parseArgs(call.args) };
  }
  yield { type: 'finish', reason: finish ?? (calls.size ? 'tool-calls' : 'stop') };
}
