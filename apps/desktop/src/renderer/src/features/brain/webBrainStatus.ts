/**
 * The account's brain's plan and usage in the web app (appu.bot/app), for Settings › Usage's cloud card: no Mac
 * follows the brain there (`brain.view`), so the page reads `GET /v1/brain` itself with its own session (client
 * `BrainClient.status()`, set up by web/webCore.ts). Only while the brain answers as a gateway for the account.
 */
import { create } from 'zustand';
import type { BrainStatus, CloudAccountView } from '@appubot/protocol';
import { IS_WEB } from '../../lib/platform';
import { useCloud } from '../cloud/cloudAccount';

export const useWebBrainStatus = create<{ status: BrainStatus | null }>()(() => ({ status: null }));

let source: (() => Promise<BrainStatus>) | null = null;
/** the web build's reader (webCore sets it: it knows the page's base and session) */
export function setWebBrainStatusSource(fn: () => Promise<BrainStatus>): void { source = fn; }

/** The web app shows the brain's card: a brain account reached as a gateway, in a tab. */
export const webBrainShown = (isWeb: boolean, v: CloudAccountView | null | undefined): boolean => isWeb && v?.brain === true && v.brainWire === true;
export function useWebBrainShown(): boolean { return useCloud((s) => webBrainShown(IS_WEB, s.view)); }

/** Reads the plan and usage again (a failure keeps what was read). */
export async function loadWebBrainStatus(): Promise<void> {
  if (!source) return;
  try { useWebBrainStatus.setState({ status: await source() }); } catch { /* kept */ }
}
