/**
 * "Download your data" (Settings › Data, where the cloud on screen has no backups): the cloud makes one file of the
 * bots with their memory and skills, the chats and their files (`cloud.export`), which is then brought here and saved.
 * Kept by cloud and outside the row, so it goes on while Settings is closed and shows again when it is back.
 */
import { create } from 'zustand';
import { errorMessage, rpc } from '../../lib/gateway';
import { brainTransport } from '../brain/brainWire';
import { fileInParts } from '../cloud/fileParts';
import { saveBlob } from '../cloud/remoteFiles';

/** the cloud answers within ten minutes, made or not */
const MAKE_TIMEOUT_MS = 11 * 60_000;

export type DataDownload = { phase: 'making' } | { phase: 'downloading'; received: number; total: number } | { phase: 'failed' };
/** by the shared plan's or team's id, `''` for the person's own */
export const useDataDownloads = create<Record<string, DataDownload | undefined>>(() => ({}));

export async function downloadData(team?: string): Promise<void> {
  const key = team ?? '';
  const now = useDataDownloads.getState()[key];
  if (now && now.phase !== 'failed') return;
  const set = (d: DataDownload | undefined) => useDataDownloads.setState({ [key]: d });
  set({ phase: 'making' });
  try {
    const file = await rpc('cloud.export', {}, { timeoutMs: MAKE_TIMEOUT_MS });
    set({ phase: 'downloading', received: 0, total: file.size });
    const bytes = await fileInParts(brainTransport(team).fetch, file, (received) => set({ phase: 'downloading', received, total: file.size }));
    saveBlob(new Blob([bytes], { type: 'application/zip' }), file.name);
    set(undefined);
  } catch (e) {
    console.warn('[cloud] download your data', errorMessage(e));
    set({ phase: 'failed' });
  }
}
