/**
 * The account's Usage Credits in the window (protocol `credits.ts`): read through its cloud account (the Mac's core, or
 * the page's own session on the web), then kept by the cloud's `credits.updated` while it is connected. Only for an
 * account whose cloud brain is on; null where the backend has none to show, and then nothing about them shows.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import type { CreditEntry, Credits, CreditsHistory } from '@appubot/protocol';
import type { GatewayLike } from '../../lib/gateway';
import { cloudCall, useCloud } from '../cloud/cloudAccount';

/** `account`: whose they are, so another account signed in never sees them */
export const useCreditsStore = create<{ account: string | null; credits: Credits | null }>()(() => ({ account: null, credits: null }));

const accountNow = (): string | null => { const v = useCloud.getState().view; return v?.signedIn && v.brain === true ? (v.account?.id ?? '') : null; };

/** The balance of the account signed in, read the first time it is asked for; null: none to show. */
export function useCredits(): Credits | null {
  const account = useCloud((s) => (s.view?.signedIn && s.view.brain === true ? (s.view.account?.id ?? '') : null));
  useEffect(() => { if (account !== null && useCreditsStore.getState().account !== account) void loadCredits(); }, [account]);
  return useCreditsStore((s) => (account !== null && s.account === account ? s.credits : null));
}

/** Reads the balance (a failed read keeps what was read); one read at a time for an account. */
let reading: { account: string; done: Promise<void> } | null = null;
export function loadCredits(): Promise<void> {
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

/** Follows the balance on the cloud's connection: read on each connect, then its events. */
export function followCredits(client: Pick<GatewayLike, 'onAny' | 'onState'>): () => void {
  const offs = [
    client.onAny((event, payload) => { if (event === 'credits.updated') useCreditsStore.setState({ account: accountNow(), credits: payload as Credits }); }),
    client.onState((s) => { if (s === 'connected') void loadCredits(); }),
  ];
  return () => { for (const off of offs) off(); };
}

export const creditsHistory = (cursor?: string): Promise<CreditsHistory> => cloudCall('cloudAccount.creditsHistory', cursor ? { cursor } : {});

/** The newest page read again over what was shown: a line still going is said anew, older pages stay. */
export function mergeNewest(page: readonly CreditEntry[], shown: readonly CreditEntry[]): CreditEntry[] {
  const ids = new Set(page.map((e) => e.id));
  return [...page, ...shown.filter((e) => !ids.has(e.id))];
}
