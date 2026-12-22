/**
 * The computers a cloud account has now (protocol `sandbox.ts`) in words: whose each is, and its time, credits and size,
 * or what it is doing while it isn't on.
 */
import { SANDBOX_SIZES, type SandboxComputer, type SandboxPhase } from '@appubot/protocol';
import { shapeShort } from './cloud';
import { formatClockDuration } from './format';
import { t, tn } from './i18n';
import { creditsNumber } from './usageCredits';

/** What one on its way is doing (being made, its files coming back); undefined: it isn't on its way. */
export function computerStep(phase: SandboxPhase | undefined): string | undefined {
  return phase === 'starting' || phase === 'restoring' ? t(`brain.computer.${phase}`) : undefined;
}

/** `failed`: it didn't start, and `detail` says why */
export function computerText(c: SandboxComputer, now = Date.now()): { title: string; detail: string; failed: boolean } {
  const title = c.botName ?? t('brain.meter.computer');
  if (c.phase === 'none') return { title, detail: c.error?.message ?? '', failed: true };
  const step = computerStep(c.phase);
  if (step) return { title, detail: step, failed: false };
  if (c.phase === 'saving') return { title, detail: t('cloud.files.saving'), failed: false };
  const minutes = Math.max(1, Math.floor((now - c.startedAt) / 60_000));
  return {
    title, failed: false,
    detail: [
      formatClockDuration(minutes * 60_000),
      ...(c.credits !== undefined ? [tn('credits.amount', c.credits, { count: creditsNumber(c.credits) })] : []),
      shapeShort(SANDBOX_SIZES[c.size]),
    ].join(' · '),
  };
}
