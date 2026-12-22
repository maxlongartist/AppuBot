/**
 * The computers the account has now (brainSandbox.ts), on the Usage page and beside a room: whose each is, its time, credits
 * and size. A click opens its screen; Stop saves its files and stops it.
 */
import { useState } from 'react';
import { computerText } from '@appubot/chat-core';
import type { SandboxComputer } from '@appubot/protocol';
import { Cloud, Stop } from '../../components/ui/icons';
import { BotAvatar, Button, Icon, ROW_HOVER, Tooltip, cn } from '../../components/ui';
import { toastCallError } from '../../lib/actions';
import { useNow } from '../../lib/hooks';
import { useT } from '../../lib/i18n';
import { useStore } from '../../lib/store';
import { openCloudDesktop } from '../cloud/DesktopView';
import { computerOfBot, startSandbox, stopSandbox, useBrainComputer, useSandbox } from './brainSandbox';

/** All of them, their count over how many the plan allows; nothing while there are none (or the backend keeps only one). */
export function SandboxList({ className, titleClass }: { className?: string; titleClass?: string }) {
  const t = useT();
  const now = useNow(30_000);
  const list = useSandbox((s) => s.computers);
  if (!useBrainComputer(useSandbox((s) => s.team)) || !list?.computers.length) return null;
  const on = list.computers.filter((c) => c.phase !== 'none').length;
  return (
    <section className={className ?? 'mt-5'} aria-label={t('nav.computers')}>
      <div className="flex items-baseline justify-between gap-3 px-2 pb-1">
        <h2 className={titleClass ?? 'text-ui font-medium text-fg-2'}>{t('nav.computers')}</h2>
        <span className="text-note text-muted tabular-nums">{t('shared.server.places', { used: on, slots: list.max })}</span>
      </div>
      {list.computers.map((c) => <ComputerRow key={c.id} computer={c} now={now} />)}
    </section>
  );
}

/** Opens a bot's own computer full screen, started first where it has none. */
export async function openBotComputer(botId: string, from?: DOMRect): Promise<void> {
  const own = (): SandboxComputer | undefined => { const l = useSandbox.getState().computers; return l ? computerOfBot(l, botId) : undefined; };
  if ((own()?.phase ?? 'none') === 'none') {
    try { await startSandbox({ botId }); } catch (e) { toastCallError(e); return; }
  }
  const c = own();
  if (c) openCloudDesktop(useSandbox.getState().team, { sandbox: c.id, ...(from ? { from } : {}) });
}

function ComputerRow({ computer: c, now }: { computer: SandboxComputer; now: number }) {
  const t = useT();
  const bot = useStore((s) => (c.botId ? s.bots.find((b) => b.id === c.botId) : undefined));
  const [stopping, setStopping] = useState(false);
  const { title, detail, failed } = computerText(c, now);
  const ready = c.phase === 'ready';
  const stop = async (): Promise<void> => {
    setStopping(true);
    try { await stopSandbox(c.id); } catch (e) { toastCallError(e); } finally { setStopping(false); }
  };
  return (
    <div className={cn('flex items-center gap-2 rounded-row px-2 py-1.5', ready && ROW_HOVER)}>
      <button
        type="button" disabled={!ready} aria-label={t('files.open', { name: title })}
        onClick={(e) => openCloudDesktop(useSandbox.getState().team, { sandbox: c.id, from: e.currentTarget.getBoundingClientRect() })}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[8px] text-start outline-none"
      >
        {bot ? <BotAvatar bot={bot} size={32} still /> : <span className="ab-pill flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-surface-2 text-fg-2"><Icon icon={Cloud} size={16} /></span>}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-copy font-medium text-fg">{title}</span>
          <span className={cn('block truncate text-note tabular-nums', failed ? 'text-danger' : 'text-muted')} title={detail}>{detail}</span>
        </span>
      </button>
      {ready ? (
        <Tooltip label={t('workflows.stop')}>
          <Button variant="ghost" size="icon-sm" icon={Stop} aria-label={`${t('workflows.stop')} ${title}`} loading={stopping} onClick={() => void stop()} />
        </Tooltip>
      ) : null}
    </div>
  );
}
