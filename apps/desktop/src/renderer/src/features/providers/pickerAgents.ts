/**
 * The agents every picker of an AI lists (chat-core `pickerAgents`): on the new cloud only those that can answer this
 * person now, and with no list of its own yet, the models an agent is known to offer.
 */
import { useMemo } from 'react';
import { agentModels, knownModels, type AgentCatalog, type Provider } from '@appubot/protocol';
import { pickerAgents } from '@appubot/chat-core';
import { useStore } from '../../lib/store';
import { useBrainCloud } from '../brain/BrainChatNotice';

/** The agents to pick from, `current` always among them. */
export function usePickerAgents(current?: string): Provider[] {
  const providers = useStore((s) => s.providers);
  const cloud = useBrainCloud();
  return useMemo(() => pickerAgents(providers, { cloud, ...(current ? { current } : {}) }), [providers, cloud, current]);
}

/**
 * The catalogs with a stand-in for each of these agents that has none: the new cloud reads an agent's models only once
 * it has run there, so one just connected gets the models it is known to offer (as a computer gives an agent it
 * couldn't read). None for an agent without a known list.
 */
export function withKnownModels(catalogs: Record<string, AgentCatalog>, agents: readonly Pick<Provider, 'id'>[]): Record<string, AgentCatalog> {
  const out = { ...catalogs };
  for (const { id } of agents) {
    if (out[id]?.models.length || out[id]?.error) continue;
    const { models, defaultModelId } = agentModels({ providerId: id, rows: knownModels(id) });
    if (models.length) out[id] = { providerId: id, models, ...(defaultModelId ? { defaultModelId } : {}), modes: out[id]?.modes ?? [], checkedAt: 0, refreshing: false };
  }
  return out;
}
