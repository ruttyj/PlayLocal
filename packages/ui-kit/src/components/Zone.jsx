// A region of the table cards can be in or be sent to (a player's bank, the build area). It
// registers itself as a flight anchor and, when `targetable`, glows and takes the tap that sends
// the selected card there (G1 "select, then tap where it goes").
import { useZoneAnchor } from '../motion/ZoneTransitions.jsx';

/**
 * props:
 *   zoneId?      flight anchor id ('bank:2')
 *   label?       a small caps caption
 *   targetable   glows and becomes a button calling onTap
 *   chosen       already tapped as one of a move's places, while the next one is picked
 *   plain        no dashed border (the zone is only an anchor and a tap target)
 *   className?   extra classes for layout
 */
export function Zone({ zoneId, label, targetable = false, chosen = false, plain = false, onTap, className = '', children }) {
    const anchorRef = useZoneAnchor(zoneId);
    const isButton = targetable && Boolean(onTap);

    const attributes = {
        ref: anchorRef,
        className: `pk-zone ${className}`.trim(),
        'data-zone-id': zoneId,
        'data-targetable': targetable ? '' : undefined,
        'data-chosen': chosen ? '' : undefined,
        'data-plain': plain ? '' : undefined,
    };

    if (isButton) {
        return (
            <div
                {...attributes}
                role="button"
                tabIndex={0}
                aria-label={label ? `Send to ${label}` : 'Send here'}
                onClick={onTap}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onTap();
                    }
                }}
            >
                {label && <div className="pk-zone__label">{label}</div>}
                {children}
            </div>
        );
    }
    return (
        <div {...attributes}>
            {label && <div className="pk-zone__label">{label}</div>}
            {children}
        </div>
    );
}
