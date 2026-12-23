/**
 * Add a device: a computer that stays (its size, disk and name, and what it uses an hour before it is made), or a
 * laptop, which is added from the app on it. Without a paid plan the first opens the plans.
 */
import { useState } from 'react';
import { deviceSize, devicePrice, diskChoices, newDeviceName, shapeShort } from '@appubot/chat-core';
import { newId, siteUrl, type WorkDeviceOffer, type WorkDevices } from '@appubot/protocol';
import { ChevronLeft, ChevronRight } from '../../components/ui/icons';
import { Button, Dialog, FIELD_LABEL, Field, Icon, Input, SETTINGS_ROW, SETTINGS_ROW_BUTTON, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, SettingsCard, SettingsSegmented, cn } from '../../components/ui';
import { errorMessage, GatewayError } from '../../lib/gateway';
import { machineParams, useT } from '../../lib/i18n';
import { useMacName } from '../../lib/macName';
import { native } from '../../lib/native';
import { ui } from '../../lib/store';
import { DeviceTile } from './WorkDevices';
import { addThisLaptop, useThisLaptop } from './ThisLaptop';
import { makeDevice, useWorkDevices } from './deviceStore';

export function AddDeviceDialog({ onClose, onAdded }: { onClose: () => void; onAdded: (id: string) => void }) {
  const [step, setStep] = useState<'pick' | 'stays'>('pick');
  const list = useWorkDevices((s) => s.list);
  if (step === 'stays' && list?.offers.length) return <StaysDialog list={list} onBack={() => setStep('pick')} onClose={onClose} onAdded={onAdded} />;
  return <PickDialog list={list} onClose={onClose} onStays={() => setStep('stays')} onAdded={onAdded} />;
}

function PickDialog({ list, onClose, onStays, onAdded }: { list: WorkDevices | null; onClose: () => void; onStays: () => void; onAdded: (id: string) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // this app is on a computer that isn't one of the devices yet
  const thisOne = useThisLaptop((s) => !!s.status && !list?.devices.some((d) => d.linkId && s.status!.links.some((l) => l.id === d.linkId)));
  const macName = useMacName();
  const lend = async (): Promise<void> => {
    setBusy(true);
    setError('');
    try { onAdded(await addThisLaptop(macName)); } catch (e) { setError(errorMessage(e) || t('devices.addFailed')); setBusy(false); }
  };
  const plans = (): void => { onClose(); ui.openPlans(); };
  const locked = list?.refused === 'plan';
  return (
    <Dialog open onClose={onClose} size="md" title={t('devices.add')} bodyClassName="pb-5">
      <SettingsCard>
        <Choice kind="stays" title={t('devices.stays')} desc={t('devices.stays.desc')} upgrade={locked} onClick={locked ? plans : onStays} disabled={!locked && !list?.offers.length} />
        <div className={cn(SETTINGS_ROW, 'flex items-center gap-3')}>
          <DeviceTile kind="laptop" />
          <span className="min-w-0 flex-1">
            <span className={cn('block', SETTINGS_ROW_TITLE)}>{thisOne ? t('prefs.devices.thisMachine', machineParams()) : t('devices.laptop')}</span>
            <span className={cn('mt-0.5 block', SETTINGS_ROW_DESCRIPTION)}>{thisOne ? macName : t('devices.laptop.web')}</span>
          </span>
          {thisOne ? <Button size="sm" variant="secondary" loading={busy} onClick={() => void lend()}>{t('devices.addIt')}</Button>
            : <Button size="sm" variant="secondary" onClick={() => void native().openExternal(siteUrl('/download'))}>{t('devices.laptop.get')}</Button>}
        </div>
      </SettingsCard>
      {error ? <p role="alert" className="mt-3 text-ui leading-[18px] text-danger">{error}</p> : null}
    </Dialog>
  );
}

function Choice({ kind, title, desc, upgrade, disabled, onClick }: { kind: string; title: string; desc?: string; upgrade: boolean; disabled?: boolean; onClick: () => void }) {
  const t = useT();
  return (
    <button type="button" disabled={disabled} onClick={onClick} className={cn(SETTINGS_ROW, SETTINGS_ROW_BUTTON, 'disabled:opacity-50')}>
      <DeviceTile kind={kind} />
      <span className="min-w-0 flex-1">
        <span className={cn('block', SETTINGS_ROW_TITLE)}>{title}</span>
        {desc ? <span className={cn('mt-0.5 block', SETTINGS_ROW_DESCRIPTION)}>{desc}</span> : null}
      </span>
      {upgrade ? <span className="shrink-0 text-ui text-muted">{t('shared.server.upgrade')}</span> : null}
      <Icon icon={ChevronRight} size={15} className="shrink-0 text-muted rtl:-scale-x-100" />
    </button>
  );
}

const sizeId = (o: WorkDeviceOffer): string => `${o.cpu}x${o.memory}`;

function StaysDialog({ list, onBack, onClose, onAdded }: { list: WorkDevices; onBack: () => void; onClose: () => void; onAdded: (id: string) => void }) {
  const t = useT();
  const [offer, setOffer] = useState(list.offers[0]!);
  const [disk, setDisk] = useState(list.offers[0]!.disk.min);
  const [name, setName] = useState(() => newDeviceName(list.devices.map((d) => d.name)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // the same for a second press: it makes one
  const [requestId] = useState(() => newId('dev'));
  const shape = { cpu: offer.cpu, memory: offer.memory, disk };
  const price = devicePrice(shape, list.rates);
  const disks = diskChoices(offer);
  const full = list.devices.filter((d) => d.kind === 'stays').length >= list.max;
  const refusal = (code: string | undefined): string => (code === 'no_credits' ? t('credits.out') : code === 'at_limit' ? t('devices.atLimit') : '');
  const said = error || (full ? t('devices.atLimit') : refusal(list.refused));
  const add = async (): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      onAdded((await makeDevice({ requestId, name: name.trim(), shape })).id);
    } catch (e) {
      if (e instanceof GatewayError && e.code === 'plan') { onClose(); ui.openPlans(); return; }
      setError((e instanceof GatewayError && refusal(e.code)) || errorMessage(e) || t('devices.addFailed'));
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={(
        <span className="flex items-center gap-1">
          <Button size="icon-sm" variant="ghost" icon={ChevronLeft} className="-ms-2" aria-label={t('common.back')} onClick={onBack} />
          {t('devices.stays')}
        </span>
      )}
      footer={<Button variant="primary" loading={busy} disabled={!name.trim() || full || !!refusal(list.refused)} onClick={() => void add()}>{t('devices.addIt')}</Button>}
    >
      <div className="flex flex-col gap-5">
        <Field label={t('bots.name')}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" spellCheck={false} />
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className={FIELD_LABEL}>{t('devices.size')}</span>
          <div role="radiogroup" aria-label={t('devices.size')} className="grid grid-cols-2 gap-2">
            {list.offers.map((o) => {
              const on = o === offer;
              return (
                <button
                  key={sizeId(o)} type="button" role="radio" aria-checked={on}
                  onClick={() => { setOffer(o); setDisk((d) => Math.min(o.disk.max, Math.max(o.disk.min, d))); }}
                  className={cn('ab-pill squircle h-9 rounded-control px-3 text-copy outline-none', on ? 'bg-fg text-[var(--ab-content)]' : 'bg-surface-2 text-fg hover:bg-surface-3 focus-visible:bg-surface-3')}
                >
                  {shapeShort(o)}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className={FIELD_LABEL}>{t('devices.disk')}</span>
          {disks.length > 1 ? (
            <SettingsSegmented label={t('devices.disk')} value={String(disks.includes(disk) ? disk : disks[0]!)} onChange={(v) => setDisk(Number(v))} options={disks.map((d) => ({ value: String(d), label: t('devices.gb', { count: d }) }))} />
          ) : <span className="text-copy text-fg-2">{t('devices.gb', { count: disks[0]! })}</span>}
        </div>
        <SettingsCard>
          <PriceRow label={t('devices.awake')} credits={price.awake} />
          <PriceRow label={t('devices.state.asleep')} credits={price.asleep} />
        </SettingsCard>
        <p className={cn('-mt-2 text-ui leading-[18px]', said ? 'text-danger' : 'text-muted')} role={said ? 'alert' : undefined} title={deviceSize(shape)}>
          {said || `${t('devices.asItRuns')} ${t('devices.stays.desc')}`}
        </p>
      </div>
    </Dialog>
  );
}

function PriceRow({ label, credits }: { label: string; credits: string }) {
  const t = useT();
  return (
    <div className={cn(SETTINGS_ROW, 'flex items-center justify-between gap-4')}>
      <span className={SETTINGS_ROW_TITLE}>{label}</span>
      <span className="text-copy text-fg-2 tabular-nums">{t('devices.perHour', { credits })}</span>
    </div>
  );
}
