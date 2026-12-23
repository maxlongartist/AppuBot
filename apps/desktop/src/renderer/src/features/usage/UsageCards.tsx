/**
 * The Usage page's cards (chat-core `usageCards.ts`, usageExtras.ts): the account's Usage Credits, the Claude included
 * with a cloud plan, the cloud's free week and storage, the person's own AI plans' limits and what custom agents say of
 * theirs, each a card with what is left in words and a short bar of what is used. Then the computers running now, each
 * with Stop: outside a group's room this is the only place that has it.
 */
import { useCallback, useEffect, useState } from 'react';
import { agentDisplayName, brainCards, computerText, creditCards, intlLocale, limitCards, type LimitTone, type PlanReach, type UsageCard } from '@appubot/chat-core';
import type { ProviderLimits, SandboxComputer } from '@appubot/protocol';
import { Button, cn } from '../../components/ui';
import { TOP_WORK, accountPlan } from '../../components/layout/accountMenu';
import { toastCallError } from '../../lib/actions';
import { useT } from '../../lib/i18n';
import { ui, useStore } from '../../lib/store';
import { stopSandbox, useBrainComputer, useSandbox } from '../brain/brainSandbox';
import { useBrain, useBrainOn } from '../brain/brainStore';
import { loadCredits, openCredits, useCredits } from '../brain/credits';
import { loadWebBrainStatus, useWebBrainShown, useWebBrainStatus } from '../brain/webBrainStatus';
import { loadCloud, useCloud } from '../cloud/cloudAccount';
import { TONE_TEXT } from '../providers/LimitMeter';
import { useAllLimits, useNow } from '../providers/useLimits';
import { wholePercent } from './machineModel';
import { answerCards, bonusCards } from './usageExtras';

/** an account counts here once its own login has read at least one window; the rest show nothing */
const withWindows = (limits: readonly ProviderLimits[]): ProviderLimits[] =>
  limits.filter((l) => l.windows.length > 0 && l.status !== 'unavailable' && l.status !== 'signed_out').sort((a, b) => b.windows.length - a.windows.length);

const STATUS_EVERY_MS = 300_000;

/** `shared`: a shared plan's or team's cloud on screen, whose credits show, and not the person's own cloud */
export function useUsageCards(shared: string | undefined): { cards: UsageCard[]; asked: boolean; reload: () => Promise<void>; openPlans: () => void } {
  const now = useNow(30_000);
  const view = useCloud((s) => s.view);
  // the web app reads the cloud's plan itself (webBrainStatus.ts); the desktop, as its Mac follows it
  const web = useWebBrainShown();
  const on = useBrainOn() || web;
  const followed = useBrain((s) => s.view?.status ?? null);
  const read = useWebBrainStatus((s) => s.status);
  const status = !on || shared ? null : web ? read : followed;
  const credits = useCredits(shared);
  const providers = useStore((s) => s.providers);
  const limits = useAllLimits(useStore((s) => s.limitsSupported));

  const [asked, setAsked] = useState(false);
  const reload = useCallback(async () => {
    setAsked(false);
    await Promise.all([loadCredits(shared), web ? loadWebBrainStatus() : undefined]);
    setAsked(true);
  }, [shared, web]);
  useEffect(() => { setAsked(false); void Promise.all([openCredits(shared), web ? loadWebBrainStatus({ opening: true }) : undefined]).then(() => setAsked(true)); }, [shared, web]);
  useEffect(() => {
    if (!web) return;
    const timer = setInterval(() => { if (!document.hidden) void loadWebBrainStatus(); }, STATUS_EVERY_MS);
    return () => clearInterval(timer);
  }, [web]);

  const team = shared ? view?.teams?.find((x) => x.team.id === shared)?.team : undefined;
  const upgrade = shared ? (team?.canManage && team.plan !== TOP_WORK ? 'work' : null) : accountPlan(view).upgrade;
  const reach: PlanReach = shared && !team?.canManage ? 'member' : upgrade ? 'own' : 'top';
  const bonus = bonusCards(view, shared, now);
  const hasBonus = bonus.length > 0;
  useEffect(() => { if (hasBonus) void loadCloud(); }, [hasBonus]);
  const cards = [
    ...(credits ? creditCards(credits, reach, now) : []),
    ...bonus,
    ...brainCards(status, reach, now),
    ...withWindows(limits).flatMap((l) => {
      const p = providers.find((x) => x.id === l.providerId);
      return limitCards(l, p ? agentDisplayName(p, providers) : l.providerId, now);
    }),
    ...answerCards(limits, providers),
  ];
  return { cards, asked, reload, openPlans: () => ui.openPlans(upgrade === 'work' ? { kind: 'auto', prefer: 'team' } : undefined) };
}

const FILL: Record<LimitTone, string> = { ok: 'bg-[var(--page-fg)]', low: 'bg-attention', out: 'bg-danger', extra: 'bg-attention' };

export function UsageCardView({ card, onPlans }: { card: UsageCard; onPlans: () => void }) {
  return (
    <section className="usage-card usage-limit" aria-label={card.title}>
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="usage-title break-words">{card.title}</h2>
        {card.line ? <p className="usage-line text-[var(--page-muted)] tabular-nums">{card.line}</p> : null}
        {card.note ? (card.plans
          ? <button type="button" className="usage-line text-[var(--page-muted)] text-start outline-none hover:text-[var(--page-fg)] focus-visible:text-[var(--page-fg)]" onClick={onPlans}>{card.note}</button>
          : <p className="usage-line text-[var(--page-muted)]">{card.note}</p>) : null}
      </div>
      {card.used === undefined ? null : (
        <div className="usage-limit-used">
          <span aria-hidden className="usage-bar"><span className={cn('block h-full rounded-full', FILL[card.tone])} style={{ width: `${card.used}%` }} /></span>
          <span className={cn('usage-pct', card.tone === 'ok' ? 'text-[var(--page-fg)]' : TONE_TEXT[card.tone])}>{wholePercent(card.used / 100, intlLocale())}</span>
        </div>
      )}
    </section>
  );
}

/** The computers the cloud on screen runs now. */
export function ComputerCards() {
  const now = useNow(30_000);
  const list = useSandbox((s) => s.computers);
  if (!useBrainComputer(useSandbox((s) => s.team)) || !list) return null;
  return <>{list.computers.map((c) => <ComputerCard key={c.id} computer={c} now={now} />)}</>;
}

function ComputerCard({ computer: c, now }: { computer: SandboxComputer; now: number }) {
  const t = useT();
  const [stopping, setStopping] = useState(false);
  const { title, detail, failed } = computerText(c, now);
  const stop = async (): Promise<void> => {
    setStopping(true);
    try { await stopSandbox(c.id); } catch (e) { toastCallError(e); } finally { setStopping(false); }
  };
  return (
    <section className="usage-card usage-computer" aria-label={title}>
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="usage-title break-words">{title}</h2>
        <p className={cn('usage-line tabular-nums', failed ? 'text-danger' : 'text-[var(--page-muted)]')}>{detail}</p>
      </div>
      {c.phase === 'ready' ? <Button variant="outline" size="sm" className="shrink-0" aria-label={`${t('workflows.stop')} ${title}`} loading={stopping} onClick={() => void stop()}>{t('workflows.stop')}</Button> : null}
    </section>
  );
}
