/**
 * The Usage page's cloud card while the account's cloud brain is on: the plan, then a meter for each of its limits
 * (the free week, the cloud computer's time, storage) and Choose a plan.
 */
import { useEffect } from 'react';
import { brainMeters, bytes, formatClockDuration, type BrainMeter } from '@appubot/chat-core';
import { useNow } from '../../lib/hooks';
import { t, tn, useT } from '../../lib/i18n';
import { ui } from '../../lib/store';
import { cn } from '../../components/ui';
import { LimitMeter, TONE_TEXT } from '../providers/LimitMeter';
import { useBrain, useBrainOn } from './brainStore';
import { loadWebBrainStatus, useWebBrainShown, useWebBrainStatus } from './webBrainStatus';

const DAY = 86_400_000;

export function meterLabel(m: BrainMeter): string { return t(`brain.meter.${m.id}`); }

/** what's left, in the meter's own unit: "5 days left", "42m left", "800 MB of 1 GB" */
export function meterValue(m: BrainMeter): string {
  const left = Math.max(0, m.cap - m.used);
  switch (m.id) {
    case 'freeWeek': return t('brain.meter.left', { amount: tn('prefs.storage.days', Math.ceil(left / DAY)) });
    case 'computer': return t('brain.meter.left', { amount: formatClockDuration(left) });
    case 'storage': return t('brain.meter.of', { used: bytes(m.used), cap: bytes(m.cap) });
  }
}

const planName = (plan: string | null | undefined): string => (!plan || plan === 'free' ? t('brain.plan.free') : plan[0]!.toUpperCase() + plan.slice(1));

export function CloudLimits({ compact }: { compact: boolean }) {
  useT();
  // the web app reads the brain's plan itself (webBrainStatus.ts); the desktop, as its Mac follows it
  const web = useWebBrainShown();
  const on = useBrainOn() || web;
  const status = useBrain((s) => s.view?.status ?? null);
  const webStatus = useWebBrainStatus((s) => s.status);
  const now = useNow(60_000);
  useEffect(() => { if (web) void loadWebBrainStatus(); }, [web, Math.floor(now / 300_000)]);
  const shown = web ? webStatus : status;
  const meters = brainMeters(shown, now);
  if (!on || !shown?.enabled || !meters.length) return null;
  const free = shown.plan === 'free' || shown.plan === null;
  return (
    <section className="usage-card" aria-label={t('brain.usage.title')}>
      <div className="flex h-7 items-center gap-2 ps-1">
        <h2 className="usage-title">{t('brain.usage.title')}</h2>
        <span className="shrink-0 rounded-[6px] bg-[var(--page-chip)] px-1.5 text-[12px] leading-5 text-[var(--page-fg-2)]">{planName(shown.plan)}</span>
        {free ? <button type="button" className="usage-cta ms-auto" onClick={() => ui.openPlans()}>{t('billing.choosePlan')}</button> : null}
      </div>
      <div className="mt-3 usage-panel">
        {meters.map((m) => compact ? (
          <div key={m.id} className="flex flex-col gap-1 px-4 py-2.5">
            <div className="flex items-center gap-2 text-note">
              <span className="min-w-0 flex-1 truncate text-fg">{meterLabel(m)}</span>
              <span className={cn('shrink-0 tabular-nums', m.tone === 'ok' ? 'text-fg-2' : TONE_TEXT[m.tone])}>{meterValue(m)}</span>
            </div>
            <LimitMeter left={m.left} tone={m.tone} className="h-[3px] w-full" />
          </div>
        ) : (
          <div key={m.id} className="grid grid-cols-[minmax(7rem,1.1fr)_minmax(0,2fr)_minmax(8rem,1fr)] items-center gap-4 px-4 py-3">
            <span className="truncate text-copy font-medium text-fg">{meterLabel(m)}</span>
            <LimitMeter left={m.left} tone={m.tone} className="h-1.5 w-full" />
            <span className={cn('text-end text-copy whitespace-nowrap tabular-nums', m.tone === 'ok' ? 'text-fg' : TONE_TEXT[m.tone])}>{meterValue(m)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
