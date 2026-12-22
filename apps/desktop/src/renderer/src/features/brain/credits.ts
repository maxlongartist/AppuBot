/**
 * The account's Usage Credits in the window (protocol `credits.ts`): read through its cloud account (the Mac's core, or
 * the page's own session on the web), then kept by the cloud's `credits.updated` while it is connected. Only for an
 * account whose cloud brain is on; null where the backend has none to show, and then nothing about them shows.
 *
 * A shared plan's or team's (`team`) are its account's own: asked over that cloud's connection (`credits.get`), as this
 * person, and kept only while it is the cloud connected.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import type { CreditEntry, Credits, CreditsHistory } from '@appubot/protocol';
import { GatewayError, type GatewayLike } from '../../lib/gateway';
import { cloudCall, useCloud } from '../cloud/cloudAccount';

/** `account`: whose they are, so another account signed in never sees them; `shared`: the connected shared plan's or team's */
export const useCreditsStore = create<{ account: string | null; credits: Credits | null; shared?: { team: string; credits: Credits | null } }>()(() => ({ account: null, credits: null }));
/** the shared plan's or team's cloud connected now */
let sharedCloud: { team: string; client: Pick<GatewayLike, 'call'> } | null = null;

const accountNow = (): string | null => { const v = useCloud.getState().view; return v?.signedIn && v.brain === true ? (v.account?.id ?? '') : null; };

/** The balance of the account signed in (with `team`, that shared plan's or team's), read the first time it is asked for; null: none to show. */
export function useCredits(team?: string): Credits | null {
  const account = useCloud((s) => (s.view?.signedIn && s.view.brain === true ? (s.view.account?.id ?? '') : null));
  useEffect(() => { if (account !== null && useCreditsStore.getState().account !== account) void loadCredits(); }, [account]);
  return useCreditsStore((s) => (team ? (s.shared?.team === team ? s.shared.credits : null) : account !== null && s.account === account ? s.credits : null));
}

/** Reads the balance (a failed read keeps what was read); one read at a time for an account. */
let reading: { account: string; done: Promise<void> } | null = null;
export function loadCredits(team?: string): Promise<void> {
  if (team) return readShared(team);
  const account = accountNow();
  if (account === null) return Promise.resolve();
  if (reading?.account === account) return reading.done;
  const mine = { account, done: read(account).finally(() => { if (reading === mine) reading = null; }) };
  reading = mine;
  return mine.done;
}

async function read(account: string): Promise<void> {
  try {
    const credits = await cloudCall('cloudAccount.credits', {});
    if (accountNow() === account) useCreditsStore.setState({ account, credits });
  } catch { /* kept */ }
}

async function readShared(team: string): Promise<void> {
  const from = sharedCloud;
  if (from?.team !== team) return;
  try {
    const credits = await from.client.call('credits.get', {});
    if (sharedCloud === from) useCreditsStore.setState({ shared: { team, credits } });
  } catch { /* kept */ }
}

/** Follows the balance on the cloud's connection (`team`: whose, where it isn't the person's own): read on each connect, then its events. */
export function followCredits(client: Pick<GatewayLike, 'call' | 'onAny' | 'onState'>, team?: string): () => void {
  if (team) sharedCloud = { team, client };
  const offs = [
    client.onAny((event, payload) => { if (event === 'credits.updated') useCreditsStore.setState(team ? { shared: { team, credits: payload as Credits } } : { account: accountNow(), credits: payload as Credits }); }),
    client.onState((s) => { if (s === 'connected') void loadCredits(team); }),
  ];
  return () => {
    for (const off of offs) off();
    if (team) { sharedCloud = null; useCreditsStore.setState({ shared: undefined }); }
  };
}

export function creditsHistory(cursor?: string, team?: string): Promise<CreditsHistory> {
  if (!team) return cloudCall('cloudAccount.creditsHistory', cursor ? { cursor } : {});
  if (sharedCloud?.team !== team) return Promise.reject(new GatewayError('disconnected', 'Not connected'));
  return sharedCloud.client.call('credits.history', cursor ? { cursor } : {});
}

/** The newest page read again over what was shown: a line still going is said anew, older pages stay. */
export function mergeNewest(page: readonly CreditEntry[], shown: readonly CreditEntry[]): CreditEntry[] {
  const ids = new Set(page.map((e) => e.id));
  return [...page, ...shown.filter((e) => !ids.has(e.id))];
}
