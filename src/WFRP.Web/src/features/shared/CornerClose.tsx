import { CloseIcon } from './icons';
import { Tooltip } from './Tooltip';

/** The ⊗ on a dialog's top-right corner. The dialog needs `dialog-frame` (scrolls below lg, overflow-visible from lg) and `max-w-[calc(100vw-3.5rem)]`.
 * The Tooltip wrapper gives it the non-zero anchor rect it needs. */
export function CornerClose({ onClick, tooltip = 'Close this dialog', inset }: { onClick: () => void; tooltip?: string; inset?: boolean }) {
  return (
    <Tooltip text={tooltip} className="absolute top-0 right-0 size-11 pointer-fine:size-8">
      <button type="button" aria-label="Close" className={inset ? 'corner-close corner-close-inset' : 'corner-close'} onClick={onClick}>
        <CloseIcon />
      </button>
    </Tooltip>
  );
}
