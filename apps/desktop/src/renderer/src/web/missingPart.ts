/**
 * The web app with a part whose file doesn't load (a tab open since before a deploy asks for files the new version
 * doesn't have): a notice with Reload. The page is never reloaded by itself, so nothing being typed is lost; a page
 * left blank is `recover-v1.js`'s. Offline it says nothing: a reload would lose the page.
 */
import { t } from '../lib/i18n';
import { pushToast } from '../lib/store';

export function watchMissingParts(): () => void {
  const on = (): void => {
    if (navigator.onLine === false) return;
    pushToast({ id: 'missing-part', level: 'warning', sticky: true, title: t('app.partFailed'), actions: [{ label: t('dashboard.reload'), primary: true, onClick: () => location.reload() }] });
  };
  window.addEventListener('vite:preloadError', on);
  return () => window.removeEventListener('vite:preloadError', on);
}
