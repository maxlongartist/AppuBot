/**
 * The computer on demand of an account whose cloud is its brain (protocol `sandbox.ts`), as the computer entry shows
 * it: where it is (read once the brain's gateway answers, then kept by its `sandbox.status` events), a start, and what
 * the screen's card reads of it. Its screen opens as a computer's does (`cloudAccount.desktopLink` answers its VNC
 * link), so the Computer tab and Open desktop are the computer's own. Only where the account has no computer of its
 * own and the brain answers as a gateway.
 */
import { create } from 'zustand';
import { hasComputer } from '@appubot/chat-core';
import type { CloudAccountView, SandboxStatus } from '@appubot/protocol';
import type { GatewayLike } from '../../lib/gateway';
import type { CloudPhase } from '../cloud/cloudView';
import type { LinkConn } from '../cloud/screenView';
import { cloudCall, useCloud } from '../cloud/cloudAccount';

/** how long `teach.start` may take where a computer on demand has to be made for it (the brain gives it as long) */
export const SANDBOX_TEACH_WAIT_MS = 10 * 60_000;

export const useSandbox = create<{ status: SandboxStatus | null }>()(() => ({ status: null }));

/** The account's own cloud is its brain, reached as a gateway, with no computer of its own. */
export const brainOwnView = (v: CloudAccountView | null | undefined): boolean => v?.brain === true && v.brainWire === true && !hasComputer(v);
export function useBrainOwn(): boolean { return useCloud((s) => brainOwnView(s.view)); }

/**
 * What the screen's card and its preview read of the computer on demand, in a computer's words: none (or being
 * saved) sleeps, being made or brought back wakes, ready runs. The brain's own connection is always up, so it stands
 * for the screen's only while that is ready; the brain unreachable is still said as it is.
 */
export function sandboxScreenState(s: SandboxStatus | null, conn: LinkConn, linkError?: string): { cloud: CloudPhase; conn: LinkConn; linkError?: string; stopped?: string } {
  const failed = conn === 'closed' || conn === 'unauthorized' || conn === 'incompatible' || !!linkError;
  const cloud: CloudPhase = !s ? 'unknown' : s.phase === 'ready' ? 'running' : s.phase === 'starting' || s.phase === 'restoring' ? 'waking' : 'asleep';
  return { cloud, conn: failed ? conn : s?.phase === 'ready' ? conn : 'idle', ...(linkError ? { linkError } : {}), ...(s?.phase === 'none' && s.error ? { stopped: s.error.message } : {}) };
}

/** The account's computer is the one on demand, and it is ready. */
export const sandboxReady = (): boolean => brainOwnView(useCloud.getState().view) && useSandbox.getState().status?.phase === 'ready';
/** It is the one on demand and it went (saved and deleted, or its time used up): a dropped screen doesn't bring it back by itself. */
export function sandboxGone(): boolean {
  const phase = useSandbox.getState().status?.phase;
  return brainOwnView(useCloud.getState().view) && (phase === 'none' || phase === 'saving');
}

/** Why it isn't there, in the cloud's own words (it didn't start, its files didn't load, its time is used up). */
export function sandboxStopped(): string | undefined {
  const s = useSandbox.getState().status;
  return brainOwnView(useCloud.getState().view) && s?.phase === 'none' ? s.error?.message : undefined;
}

const set = (status: SandboxStatus | null): void => { if (status) useSandbox.setState({ status }); };

/** Reads where it is now. */
export async function loadSandbox(): Promise<void> {
  if (!brainOwnView(useCloud.getState().view)) return;
  set(await cloudCall('cloudAccount.sandbox', {}).catch(() => null));
}

/** Starts it (one made unless one is there or on its way); why it can't be is in its status (`sandboxStopped`). */
export async function startSandbox(): Promise<SandboxStatus> {
  const s = await cloudCall('cloudAccount.sandboxStart', {});
  set(s);
  return s;
}

/** Follows it on the brain's connection: read on each connect, then its events. */
export function followSandbox(client: Pick<GatewayLike, 'onAny' | 'onState'>): () => void {
  const offs = [
    client.onAny((event, payload) => { if (event === 'sandbox.status') set(payload as SandboxStatus); }),
    client.onState((s) => { if (s === 'connected') void loadSandbox(); }),
  ];
  return () => { for (const off of offs) off(); useSandbox.setState({ status: null }); };
}
