/**
 * The Usage page's Usage Credits: what is left of each bucket, when the month's renew, and what used them.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { creditEntryText, creditMeters, creditsChange, creditsLeftOf, creditsNumber, creditsRenewal, intlLocale } from '@appubot/chat-core';
import type { CreditEntry } from '@appubot/protocol';
import { Cloud, CreditCard } from '../../components/ui/icons';
import { Icon, Spinner } from '../../components/ui';
import { useNow } from '../../lib/hooks';
import { useT } from '../../lib/i18n';
import { ProviderLogo } from '../providers/providerLogos';
import { ScrollTable } from '../usage/ScrollTable';
import { MeterRow } from './CloudLimits';
import { creditsHistory, loadCredits, mergeNewest, useCredits } from './credits';

const METER_LABEL = { month: 'credits.month', computer: 'brain.meter.computer', other: 'credits.other' } as const;

/** `team`: a shared plan's or team's cloud, whose credits these are */
export function CreditsCard({ compact, team }: { compact: boolean; team?: string }) {
  const t = useT();
  const credits = useCredits(team);
  const now = useNow(60_000);
  useEffect(() => { void loadCredits(team); }, [team]);
  if (!credits) return null;
  const renewal = creditsRenewal(credits, now);
  const meters = creditMeters(credits);
  return (
    <section className="usage-card" aria-label={t('credits.title')}>
      <div className="flex h-7 items-center justify-between gap-3 ps-1">
        <h2 className="usage-title">{t('credits.title')}</h2>
        {renewal ? <span className="usage-muted shrink-0 pe-1">{renewal}</span> : null}
      </div>
      {meters.length || credits.bought > 0 ? (
        <div className="mt-3 usage-panel">
          {meters.map((m, i) => <MeterRow key={`${m.id}${i}`} compact={compact} label={t(METER_LABEL[m.id])} left={m.percent} tone={m.tone} value={creditsLeftOf(m)} />)}
          {credits.bought > 0 ? <MeterRow compact={compact} label={t('credits.bought')} tone="ok" value={t('brain.meter.left', { amount: creditsNumber(credits.bought) })} /> : null}
        </div>
      ) : null}
      <History key={team ?? ''} left={credits.left} team={team} />
    </section>
  );
}

/** What moved the balance, newest first; `left`: the balance, whose change reads the newest page again. Nothing where the cloud keeps it to the plan's owner. */
function History({ left, team }: { left: number; team?: string }) {
  const t = useT();
  const [entries, setEntries] = useState<CreditEntry[] | null>(null);
  const [next, setNext] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [refused, setRefused] = useState(false);
  const [more, setMore] = useState(false);
  const paged = useRef(false);
  const read = useCallback(async () => {
    try {
      const page = await creditsHistory(undefined, team);
      setEntries((shown) => mergeNewest(page.entries, shown ?? []));
      if (!paged.current) setNext(page.next);
      setFailed(false);
    } catch (e) { if ((e as { code?: unknown }).code === 'forbidden') setRefused(true); else setFailed(true); }
  }, [team]);
  useEffect(() => { void read(); }, [read, left]);
  const older = async () => {
    if (!next || more) return;
    setMore(true);
    try {
      const page = await creditsHistory(next, team);
      paged.current = true;
      setEntries((shown) => mergeNewest(shown ?? [], page.entries));
      setNext(page.next);
    } catch { /* the button stays */ }
    setMore(false);
  };
  if (refused) return null;
  if (!entries) {
    return failed
      ? <button type="button" className="usage-cta mt-4" onClick={() => void read()}>{t('prefs.voice.retry')}</button>
      : <div className="flex h-16 items-center justify-center text-[var(--page-muted)]"><Spinner size={16} /></div>;
  }
  if (!entries.length) return <p className="usage-muted mt-4 ps-1">{t('credits.none')}</p>;
  return (
    <div className="mt-3">
      <ScrollTable
        head={[t('routines.history'), t('prefs.usage.col.date'), t('credits.col')]}
        body={entries.map((e) => [<EntryName key="n" entry={e} />, when(e.until ?? e.at), <span key="c" className={e.credits > 0 ? 'text-[var(--page-fg)]' : undefined}>{creditsChange(e.credits)}</span>])}
        clicks={[]}
      />
      {next ? <button type="button" className="usage-top-btn mt-1 -ms-1" aria-busy={more} onClick={() => void older()}>{t('apps.view.more')}</button> : null}
    </div>
  );
}

function EntryName({ entry }: { entry: CreditEntry }): ReactNode {
  const { title, bot, detail } = creditEntryText(entry);
  const sub = [bot, detail].filter(Boolean).join(' · ');
  return (
    <span className="flex min-w-40 items-center gap-3">
      <span className="grid size-[18px] shrink-0 place-items-center text-[var(--page-muted)]">
        {entry.kind === 'claude' ? <ProviderLogo id="claude-code" size={16} className="text-fg" /> : <Icon icon={entry.kind === 'computer' ? Cloud : CreditCard} size={17} />}
      </span>
      <span className="min-w-0">
        <span className="block text-[var(--page-fg)]">{title}</span>
        {sub ? <span className="block text-ui text-muted">{sub}</span> : null}
      </span>
    </span>
  );
}

const when = (ts: number): string => new Date(ts).toLocaleString(intlLocale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
