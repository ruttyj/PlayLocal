// The viewer's hand: a fan of cards that tightens as it grows so it always fits its width, with
// tap-to-select (G1). Selected cards lift; the table decides what a selection means.
import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Card } from './Card.jsx';
import { cardWidths } from '../tokens.js';
import { useZoneAnchor } from '../motion/ZoneTransitions.jsx';
import { useMotionPreset } from '../motion/presets.js';

// The widest gap between card edges: below this many cards the fan doesn't need to overlap.
const MAX_VISIBLE_FRACTION = 0.78;
// The least of each card that stays visible before the hand scrolls instead of tightening more.
const MIN_VISIBLE_PX = 18;
const MAX_TILT_DEGREES = 4;
const SELECTED_LIFT_PX = 20;

/**
 * The fan for `count` cards of `cardWidth` in `containerWidth`: per card { rotate, y, offset },
 * where offset is the margin-left (negative to overlap) and y drops the outer cards along an arc.
 * `scrolls` is true when even the tightest overlap doesn't fit.
 */
export function fanLayout({ count, cardWidth, containerWidth }) {
    if (count === 0) {
        return { slots: [], scrolls: false };
    }

    const roomForOthers = Math.max(containerWidth - cardWidth, 0);
    let step = cardWidth * MAX_VISIBLE_FRACTION;
    if (count > 1) {
        step = Math.min(step, roomForOthers / (count - 1));
    }
    const scrolls = step < MIN_VISIBLE_PX;
    step = Math.max(step, MIN_VISIBLE_PX);

    const middle = (count - 1) / 2;
    const tilt = Math.min(MAX_TILT_DEGREES, 24 / Math.max(count, 1));
    const slots = [];
    for (let index = 0; index < count; index += 1) {
        const fromMiddle = index - middle;
        slots.push({
            rotate: fromMiddle * tilt,
            y: Math.abs(fromMiddle) * Math.abs(fromMiddle) * 0.9,
            offset: index === 0 ? 0 : step - cardWidth,
        });
    }
    return { slots, scrolls };
}

function useElementWidth(fallback) {
    const ref = useRef(null);
    const [width, setWidth] = useState(fallback);

    useEffect(() => {
        const element = ref.current;
        if (!element || typeof ResizeObserver === 'undefined') {
            return undefined;
        }
        const observer = new ResizeObserver((entries) => {
            setWidth(entries[0].contentRect.width);
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    return [ref, width];
}

function isSelected(selected, id) {
    if (selected instanceof Set) {
        return selected.has(id);
    }
    if (Array.isArray(selected)) {
        return selected.includes(id);
    }
    return selected === id;
}

/**
 * props:
 *   cards       [{ id, face, disabled? }] in hand order
 *   selected    the selected id, or an array / Set of ids
 *   onSelect?   (id) => void, called on tap; without it the hand is read-only
 *   size        card size ('md')
 *   cardWidth?  the cards' width in px, instead of the size's own
 *   zoneId?     flight anchor id (e.g. 'hand:2')
 *   hiddenIds?  a Set of ids not to draw (cards still flying in)
 *   dragHandleProps?  (id) => props for a card's slot, or undefined when it can't be dragged
 *               (useCardDrag's handleProps), so a card can also be dragged onto a glowing place
 */
export function Hand({ cards, selected = null, onSelect, size = 'md', cardWidth: customWidth, zoneId, hiddenIds, dragHandleProps, label = 'Your hand' }) {
    const [measureRef, containerWidth] = useElementWidth(360);
    const anchorRef = useZoneAnchor(zoneId);
    const { transition } = useMotionPreset();
    const cardWidth = customWidth ?? cardWidths[size];
    const cardStyle = customWidth ? { '--w': `${customWidth}px` } : undefined;
    const { slots, scrolls } = fanLayout({ count: cards.length, cardWidth, containerWidth });

    const setRefs = (element) => {
        measureRef.current = element;
        anchorRef(element);
    };

    return (
        <div
            ref={setRefs}
            className="pk-hand"
            role="group"
            aria-label={label}
            data-zone-id={zoneId}
            data-scrolls={scrolls ? '' : undefined}
            style={{ overflowX: scrolls ? 'auto' : 'visible', justifyContent: scrolls ? 'flex-start' : 'center' }}
        >
            {cards.map((card, index) => {
                const slot = slots[index];
                const cardIsSelected = isSelected(selected, card.id);
                const isHidden = hiddenIds?.has(card.id);
                return (
                    <motion.div
                        key={card.id}
                        className="pk-hand__slot"
                        style={{ marginLeft: slot.offset, zIndex: index, visibility: isHidden ? 'hidden' : 'visible' }}
                        initial={false}
                        animate={{ rotate: slot.rotate, y: slot.y - (cardIsSelected ? SELECTED_LIFT_PX : 0) }}
                        transition={transition}
                        {...dragHandleProps?.(card.id)}
                    >
                        <Card
                            face={card.face}
                            size={size}
                            style={cardStyle}
                            selected={cardIsSelected}
                            disabled={card.disabled}
                            onTap={onSelect ? () => onSelect(card.id) : undefined}
                        />
                    </motion.div>
                );
            })}
        </div>
    );
}
