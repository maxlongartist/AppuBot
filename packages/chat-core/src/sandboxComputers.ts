/**
 * The computers a cloud account has now (protocol `sandbox.ts`) in words: whose each is, and its time, credits and size,
 * or what it is doing while it isn't on.
 */
import { SANDBOX_SIZES, type SandboxComputer, type SandboxPhase } from '@appubot/protocol';
import { shapeShort } from './cloud';
import { formatClockDuration } from './format';
import { t, tn } from './i18n';
import { creditsNumber } from './usageCredits';

/** What one on its way says; undefined: it isn't on its way. (`restoring`: a backend from before says it while it starts.) */
export function computerStep(phase: SandboxPhase | undefined): string | undefined {
  return phase === 'starting' || phase === 'restoring' ? t('brain.computer.starting') : undefined;
}

/** A bot's computer by its name: "Scout", and "Scout 2" for its second. */
export const numberedName = (name: string, number = 1): string => (number > 1 ? `${name} ${number}` : name);

/** `failed`: it didn't start, and `detail` says why */
export function computerText(c: SandboxComputer, now = Date.now()): { title: string; detail: string; failed: boolean } {
  const title = numberedName(c.botName ?? t('brain.meter.computer'), c.number);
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
