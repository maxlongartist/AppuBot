/**
 * A cloud plan in Settings › Agents › Add (planStore.ts): connected (the account and tier, Disconnect), needing a new
 * sign-in (Reconnect), or to sign in: a link and a code for ChatGPT, Copilot and Grok, a token from `claude
 * setup-token` for Claude.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { PlanId, PlanOption } from '@appubot/protocol';
import { Check, Copy, ExternalLink, Terminal } from '../../components/ui/icons';
import { Badge, Button, FIELD_HINT, Field, Input, SETTINGS_CARD, Spinner, cn } from '../../components/ui';
import { native } from '../../lib/native';
import { IS_MAC } from '../../lib/platform';
import { machineParams, t, useT } from '../../lib/i18n';
import { PLAN_NAMES, cancelPlanSignIn, disconnectPlan, loadPlans, signInPlan, usePlans } from './planStore';

interface Actions { at: HTMLElement | null; formId: string; onCancel: () => void }

function Footer({ actions, children }: { actions: Actions; children?: ReactNode }) {
  const tr = useT();
  if (!actions.at) return null;
  return createPortal(<><Button variant="ghost" onClick={actions.onCancel}>{tr('common.cancel')}</Button>{children}</>, actions.at);
}

export function PlanPane({ plan, actions }: { plan: PlanId; actions: Actions }) {
  const tr = useT();
  const option = usePlans((s) => s.view?.plans.find((p) => p.plan === plan));
  const loaded = usePlans((s) => !!s.view);
  const loadError = usePlans((s) => s.error);
  const signIn = usePlans((s) => (s.signIn?.plan === plan ? s.signIn : null));
  const busy = usePlans((s) => !!s.busy[plan]);
  const failed = usePlans((s) => s.failed[plan]);
  const [again, setAgain] = useState(false);
  useEffect(() => { void loadPlans(); }, []);

  if (!loaded) {
    return loadError
      ? <><p className="selectable text-ui leading-snug text-danger">{loadError}</p><Footer actions={actions}><Button variant="outline" onClick={() => void loadPlans()}>{tr('cloud.tryAgain')}</Button></Footer></>
      : <><div className="flex justify-center py-6"><Spinner size={18} /></div><Footer actions={actions} /></>;
  }
  if (!option || (!option.available && !option.connection)) {
    return <><p className="text-ui text-muted">{tr('brain.plan.unavailable')}</p><Footer actions={actions} /></>;
  }
  const c = option.connection;
  const following = !!signIn && (signIn.state === 'starting' || signIn.state === 'waiting');
  const ended = signIn && (signIn.state === 'failed' || signIn.state === 'expired');
  if (following) return <DeviceCode url={signIn.url} code={signIn.code} actions={actions} />;
  if (c && !again) {
    return <Connected option={option} actions={actions} busy={busy} onReconnect={() => { if (option.signIn === 'device') void signInPlan(plan); else setAgain(true); }} />;
  }
  if (option.signIn === 'paste') return <PasteToken plan={plan} actions={actions} busy={busy} failed={failed} onDone={() => setAgain(false)} />;
  return (
    <div className="flex flex-col gap-3">
      {ended ? <p className="selectable text-ui leading-snug text-danger">{signIn?.message ?? (signIn?.state === 'expired' ? tr('brain.plan.expired') : tr('brain.plan.failed'))}</p> : null}
      {failed ? <p className="selectable text-ui leading-snug text-danger">{failed}</p> : null}
      <Footer actions={actions}>
        <Button variant="primary" loading={busy} disabled={!option.available} onClick={() => void signInPlan(plan)}>{ended || failed ? tr('cloud.tryAgain') : tr('brain.plan.signIn')}</Button>
      </Footer>
    </div>
  );
}

function Connected({ option, actions, busy, onReconnect }: { option: PlanOption; actions: Actions; busy: boolean; onReconnect: () => void }) {
  const tr = useT();
  const c = option.connection!;
  const reconnect = c.state === 'reconnect';
  return (
    <div className="flex flex-col gap-3">
      <div className={cn(SETTINGS_CARD, 'flex items-center gap-3 px-4 py-3')}>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="selectable truncate text-copy font-medium text-fg">{c.account ?? PLAN_NAMES[option.plan]}</span>
          {c.tier ? <span className="truncate text-note text-muted">{c.tier}</span> : null}
        </div>
        {reconnect ? <Badge tone="warning" className="shrink-0">{tr('brain.plan.signInAgain')}</Badge> : <Badge tone="success" className="shrink-0">{tr('agents.registry.added')}</Badge>}
      </div>
      <Footer actions={actions}>
        <Button variant="outline" loading={busy && !reconnect} onClick={() => void disconnectPlan(option.plan)}>{tr('brain.plan.disconnect')}</Button>
        {reconnect && option.available ? <Button variant="primary" loading={busy} onClick={onReconnect}>{tr('brain.plan.reconnect')}</Button> : null}
      </Footer>
    </div>
  );
}

function DeviceCode({ url, code, actions }: { url: string | null; code: string | null; actions: Actions }) {
  const tr = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col items-center gap-3 py-1">
      {code ? <div className="selectable ab-pill rounded-control-lg bg-surface-2 px-5 py-3 font-mono text-[24px] tracking-[0.12em] text-fg">{code}</div> : <Spinner size={18} />}
      {url ? (
        <>
          <div className="flex items-center gap-2">
            {code ? <Button size="sm" variant="outline" icon={copied ? Check : Copy} onClick={() => { void navigator.clipboard.writeText(code); setCopied(true); }}>{copied ? tr('cloud.agents.copied') : tr('cloud.agents.copyCode')}</Button> : null}
            <Button size="sm" variant="primary" icon={ExternalLink} onClick={() => void native().openExternal(url)}>{tr('cloud.agents.openLink')}</Button>
          </div>
          <p className="selectable line-clamp-2 text-center text-note break-all text-muted">{url}</p>
        </>
      ) : null}
      <p className="flex items-center gap-2 text-note text-muted"><Spinner size={12} /> {tr('cloud.agents.waitingApprove')}</p>
      <Footer actions={{ ...actions, onCancel: () => { void cancelPlanSignIn(); actions.onCancel(); } }} />
    </div>
  );
}

function PasteToken({ plan, actions, busy, failed, onDone }: { plan: PlanId; actions: Actions; busy: boolean; failed: string | undefined; onDone: () => void }) {
  const tr = useT();
  const [token, setToken] = useState('');
  const { thisMachine } = machineParams();
  const submit = async (): Promise<void> => { if (token.trim() && (await signInPlan(plan, token.trim()))) { setToken(''); onDone(); } };
  return (
    <form id={actions.formId} className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="flex flex-col gap-1.5">
        <span className="text-copy font-medium text-fg">{tr('cloud.agents.makeToken', { thisMachine })}</span>
        <div className="flex items-center gap-2">
          <code className="selectable ab-pill min-w-0 flex-1 truncate rounded-control bg-surface-2 px-3 py-1.5 font-mono text-ui text-fg">claude setup-token</code>
          <Button size="sm" variant="outline" icon={Terminal} onClick={() => void native().openTerminal('claude setup-token')}>{tr('cloud.agents.runIn', { terminal: IS_MAC ? 'Terminal' : t('cloud.agents.theTerminal') })}</Button>
        </div>
        <span className={FIELD_HINT}>{tr('cloud.agents.tokenHint')}</span>
      </div>
      <Field label={tr('cloud.agents.pasteHere')}>
        <Input autoFocus type="password" autoComplete="off" spellCheck={false} className="font-mono" placeholder="sk-ant-…" value={token} onChange={(e) => setToken(e.target.value)} />
      </Field>
      {failed ? <p className="selectable text-ui leading-snug text-danger">{failed}</p> : null}
      <Footer actions={actions}>
        <Button type="submit" form={actions.formId} variant="primary" loading={busy} disabled={!token.trim()}>{tr('brain.plan.connect')}</Button>
      </Footer>
    </form>
  );
}
