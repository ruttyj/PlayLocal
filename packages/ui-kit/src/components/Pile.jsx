// A pile: its top card (or a dashed empty slot), a hint of depth underneath when it holds more
// than one, and a count badge. Used for decks, discards, build piles and stock piles.
import { Card } from './Card.jsx';
import { useZoneAnchor } from '../motion/ZoneTransitions.jsx';
import { cardWidths } from '../tokens.js';

// How many under-cards to draw for depth; more would only cost paint.
const MAX_DEPTH_LAYERS = 2;

function depthLayers(count) {
    const layers = [];
    const depth = Math.min(Math.max(count - 1, 0), MAX_DEPTH_LAYERS);
    for (let layer = depth; layer >= 1; layer -= 1) {
        layers.push(
            <span
                key={layer}
                className="pk-pile__under"
                style={{ transform: `translate(${layer * 2}px, ${layer * 2}px)` }}
                aria-hidden="true"
            />,
        );
    }
    return layers;
}

/**
 * props:
 *   zoneId?     registers the pile as a flight anchor (useZoneTransitions) under this id
 *   top         the top card's face; null for face down; undefined when the pile is empty
 *   count       how many cards it holds (badge shown from 2, or always with `showCount`)
 *   size        a card size ('md' by default)
 *   label?      a caption under the pile
 *   emptyLabel? text inside the empty slot
 *   targetable, disabled, onTap: as on Card (an empty pile can be a target too)
 */
export function Pile({
    zoneId,
    top,
    count = 0,
    size = 'md',
    label,
    emptyLabel = '',
    showCount = false,
    targetable = false,
    disabled = false,
    onTap,
    backTone,
}) {
    const anchorRef = useZoneAnchor(zoneId);
    const isEmpty = count === 0 || top === undefined;
    const isCountShown = showCount || count > 1;

    let body;
    if (isEmpty) {
        body = (
            <button
                type="button"
                className="pk-empty-slot"
                data-size={size}
                data-targetable={targetable ? '' : undefined}
                disabled={!onTap || disabled}
                onClick={onTap}
                aria-label={label ? `${label}, empty` : 'Empty pile'}
            >
                {emptyLabel}
            </button>
        );
    } else {
        body = (
            <div className="pk-pile__stack" style={{ '--w': `${cardWidths[size]}px` }}>
                {depthLayers(count)}
                <Card
                    face={top}
                    size={size}
                    targetable={targetable}
                    disabled={disabled}
                    onTap={onTap}
                    backTone={backTone}
                />
            </div>
        );
    }

    return (
        <div className="pk-pile" ref={anchorRef} data-zone-id={zoneId}>
            {isCountShown && !isEmpty && <span className="pk-pile__count">{count}</span>}
            {body}
            {label && <span className="pk-pile__label">{label}</span>}
        </div>
    );
}
