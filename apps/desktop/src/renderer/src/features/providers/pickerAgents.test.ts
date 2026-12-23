import { describe, expect, it, vi } from 'vitest';
import type { AgentCatalog } from '@appubot/protocol';

vi.mock('../brain/BrainChatNotice', () => ({ useBrainCloud: () => true }));
const { withKnownModels } = await import('./pickerAgents');

const catalog = (providerId: string, more: Partial<AgentCatalog> = {}): AgentCatalog => ({ providerId, models: [], modes: [], checkedAt: 1, refreshing: false, ...more });

describe('withKnownModels', () => {
  const agents = ['appubot-ai', 'claude-code', 'grok', 'copilot'].map((id) => ({ id }));

  it('gives an agent just connected the models it is known to offer', () => {
    const out = withKnownModels({}, agents);
    expect(out['claude-code']!.models.map((m) => m.id)).toContain('claude-opus-5-5');
    expect(out['claude-code']!.defaultModelId).toBeTruthy();
    expect(out.grok!.models.length).toBeGreaterThan(0);
  });

  it('makes up nothing for one without a known list', () => {
    const out = withKnownModels({}, agents);
    expect(out.copilot).toBeUndefined();
    expect(out['appubot-ai']).toBeUndefined();
  });

  it('leaves what was read, and what went wrong, as they are', () => {
    const read = catalog('claude-code', { models: [{ id: 'm', name: 'M' }] });
    const failed = catalog('grok', { error: 'Authentication required' });
    const out = withKnownModels({ 'claude-code': read, grok: failed }, agents);
    expect(out['claude-code']).toBe(read);
    expect(out.grok).toBe(failed);
  });
});
