/** The side panel's list (panelBoxes.css): one card, each row a tile in its own colour, its name and where it leads. */
import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { Icon } from '../ui';
import { ChevronRight, type IconComponent } from '../ui/icons';

export function PanelRows({ children }: { children: ReactNode }) {
  return <div className="panel-list squircle">{children}</div>;
}

/** `value`: a word at the end; `mark`: what a click does there, for a row that opens no page; `id`: its page's. */
export function PanelRow({ id, icon, tone, label, value, failed, mark = ChevronRight, onClick }: {
  id?: string; icon: IconComponent; tone: string; label: string; value?: string; failed?: boolean; mark?: IconComponent; onClick: (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button" className="panel-row" data-panel-row={id} style={{ '--row-tone': tone } as CSSProperties}
      // Safari gives a clicked button no focus, and a page goes back to the row it came from
      onClick={(e) => { e.currentTarget.focus({ preventScroll: true }); onClick(e); }}
    >
      <span className="panel-tile squircle"><Icon icon={icon} size={17} /></span>
      <span className="panel-row-line">
        <span className="panel-row-name">{label}</span>
        {value ? <span className="panel-row-value" data-failed={failed || undefined}>{value}</span> : null}
        <span className="panel-row-mark" data-rtl-mirror={mark === ChevronRight ? '' : undefined}><Icon icon={mark} size={16} /></span>
      </span>
    </button>
  );
}
