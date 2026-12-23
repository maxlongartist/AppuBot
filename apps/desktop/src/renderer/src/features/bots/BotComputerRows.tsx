/**
 * The top of a bot's side panel while the bot is at work on a computer: a row for each, by its name, that opens its
 * screen. A bot has no computer of its own to show here the rest of the time.
 */
import type { Bot, ComputerStatus, SandboxComputer, SandboxStatus } from '@appubot/protocol';
import { computerState, numberedName } from '@appubot/chat-core';
import { Maximize2, Monitor } from '../../components/ui/icons';
import { PanelRow } from '../../components/layout/PanelRows';
import { useT } from '../../lib/i18n';
import { useStore } from '../../lib/store';
import { useBrainComputer, useSandbox } from '../brain/brainSandbox';
import { useCloudLink } from '../cloud/cloudClient';
import { openCloudDesktop, useScreenTitle } from '../cloud/DesktopView';

/** A computer made for a task is in use while it starts, while something runs on it, and between the steps of a chat at work. */
export const inUse = (c: SandboxStatus | null, working: boolean): boolean =>
  c?.phase === 'starting' || c?.phase === 'restoring' || (c?.phase === 'ready' && (!!c.busy || working));

/** Whether a bot is at work on the computer the app is on: on its own screen there, or on the one they share. */
export function usesComputer(c: ComputerStatus | null | undefined, botId: string, botOf: (threadId: string) => string | undefined): boolean {
  if (c?.screens) return c.screens.some((s) => s.botId === botId && (s.busy || s.state === 'starting'));
  return !!c?.busy && !!c.activeThreadId && botOf(c.activeThreadId) === botId;
}

type InUse = { key: string; name: string; starting?: string; open: { sandbox?: string; screen?: string } };

export function useBotComputers(bot: Bot): InUse[] {
  const t = useT();
  const cloud = useCloudLink((s) => s.computer === 'cloud');
  const team = useCloudLink((s) => s.team);
  const demand = useBrainComputer(team);
  const one = useSandbox((s) => s.status);
  const list = useSandbox((s) => s.computers);
  const working = useStore((s) => s.threads.some((x) => x.botId === bot.id && x.status === 'running'));
  const uses = useStore((s) => usesComputer(s.computer, bot.id, (id) => s.threads.find((x) => x.id === id)?.botId));
  const ownScreen = useStore((s) => !!s.computer?.screens);
  const title = useScreenTitle(team);
  // on this computer itself its screen is right here
  if (!cloud) return [];
  if (!demand) return uses ? [{ key: 'own', name: title, open: { screen: ownScreen ? bot.id : undefined } }] : [];
  const row = (c: SandboxStatus, o: Pick<InUse, 'key' | 'open'>, number?: number): InUse =>
    ({ ...o, name: t('nav.panel.box.computer', { name: numberedName(bot.name, number) }), starting: computerState(c)?.text });
  if (!list) return one && working && inUse(one, working) ? [row(one, { key: 'one', open: { screen: ownScreen ? bot.id : undefined } })] : [];
  return list.computers
    .filter((c: SandboxComputer) => c.botId === bot.id && inUse(c, working))
    .map((c) => row(c, { key: c.id, open: { sandbox: c.id, screen: bot.id } }, c.number));
}

export function BotComputerRow({ computer: c }: { computer: InUse }) {
  const team = useCloudLink((s) => s.team);
  return (
    <PanelRow
      icon={Monitor} tone="#4f8cff" label={c.name} value={c.starting} mark={Maximize2}
      onClick={(e) => openCloudDesktop(team, { ...c.open, from: e.currentTarget.getBoundingClientRect() })}
    />
  );
}
