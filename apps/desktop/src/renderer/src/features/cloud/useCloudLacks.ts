import { useStore } from '../../lib/store';
import { cloudLacks, serverLacks, type CloudLacks, type ServerLacks } from './cloudView';
import { useCloudLink } from './cloudClient';
import { useCloud } from './cloudAccount';
import { brainOwnView, useBrainOwn, useSandbox } from '../brain/brainSandbox';

/**
 * What the computer on screen can't do because it is an AppuBot Cloud computer (its `SystemInfo.cloud`): voice, power
 * and lid, the system's permissions, teach recording, the agent cursor, Vault payment cards. Nothing, on this Mac.
 */
export function useCloudLacks(): CloudLacks {
  const lacks = cloudLacks(useStore((s) => s.system));
  // teach mode records on a screen
  return useNoSandbox() ? { ...lacks, teach: true } : lacks;
}

/** On an account whose cloud is its brain with no computer on demand to open: its status is read only where there is one. */
export function noSandbox(): boolean {
  const l = useCloudLink.getState();
  return l.computer === 'cloud' && !l.team && brainOwnView(useCloud.getState().view) && !useSandbox.getState().status;
}
export function useNoSandbox(): boolean {
  const own = useCloudLink((s) => s.computer === 'cloud' && !s.team);
  const brain = useBrainOwn();
  return useSandbox((s) => !s.status) && own && brain;
}

/** What the computer on screen can't do because it is one of the person's own servers (`serverLacks`). Nothing elsewhere. */
export function useServerLacks(): ServerLacks {
  const cloud = useStore((s) => s.system?.cloud);
  const team = useCloudLink((s) => (s.computer === 'cloud' ? s.team : undefined));
  return serverLacks({ system: { cloud }, team });
}
