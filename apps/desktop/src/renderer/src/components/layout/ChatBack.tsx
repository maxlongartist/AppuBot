import { Icon, useLiquidGlass } from '../ui';
import { ChevronLeft } from '../ui/icons';
import { ui, useStore } from '../../lib/store';
import { useT } from '../../lib/i18n';

/** The open chat's way back to the list in a narrow window: a round glass button at the start of its header. */
export function ChatBack() {
  const narrow = useStore((s) => s.narrow);
  return narrow ? <BackButton /> : null;
}

function BackButton() {
  const t = useT();
  const glass = useLiquidGlass<HTMLButtonElement>();
  return (
    <button ref={glass} type="button" aria-label={t('common.back')} onClick={ui.showList} className="chat-identity-mini liquid-glass" data-rtl-mirror>
      <Icon icon={ChevronLeft} size={20} />
    </button>
  );
}
