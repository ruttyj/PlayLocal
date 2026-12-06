// The viewer's hand as a fan. It is ui-kit's Hand laid out with the kit's own fanLayout, but
// each card is a PdCard so split bands, glowing targets and dimmed cards show; ui-kit's Hand
// only takes a face per card (a promotion candidate: let Hand pass a look per card).
import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { cardWidths, dropTargetProps, fanLayout, useMotionPreset, useZoneAnchor } from '@play/ui-kit';
import { cardKey } from '../model/targeting.js';
import { PdCard } from './PdCard.jsx';

const SELECTED_LIFT_PX = 22;
const TILT_ALLOWANCE_PX = 24;

const noDrag = () => undefined;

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

/**
 * props:
 *   view, cards        the view and the hand's cards, in hand order
 *   size               card size
 *   zoneId             flight anchor ('hand:2')
 *   stateOf(card)      { selected, targetable, dimmed } for a card
 *   onTap(card)        a tap on a card
 *   hiddenIds          card ids not to draw (still flying in)
 *   dragHandleProps(card)  props that let the card be dragged onto a glowing place, or
 *                      undefined when it can't be (ui-kit useCardDrag)
 */
export function HandFan({ view, cards, size, zoneId, stateOf, onTap, hiddenIds, dragHandleProps = noDrag }) {
    const [measureRef, containerWidth] = useElementWidth(360);
    const anchorRef = useZoneAnchor(zoneId);
    const { transition } = useMotionPreset();
    // The outer cards tilt past their slot, so the fan is laid out a little narrower than its row.
    const fanWidth = Math.max(containerWidth - TILT_ALLOWANCE_PX, cardWidths[size]);
    const { slots, scrolls } = fanLayout({ count: cards.length, cardWidth: cardWidths[size], containerWidth: fanWidth });

    const setRefs = (element) => {
        measureRef.current = element;
        anchorRef(element);
    };

    return (
        <div
            ref={setRefs}
            className="pk-hand pd-hand"
            role="group"
            aria-label="Your hand"
            data-zone-id={zoneId}
            data-scrolls={scrolls ? '' : undefined}
            style={{ overflowX: scrolls ? 'auto' : 'visible', justifyContent: scrolls ? 'flex-start' : 'center' }}
        >
            {cards.length === 0 && <p className="pd-hand__empty">No cards in hand</p>}
            {cards.map((card, index) => {
                const slot = slots[index];
                const state = stateOf(card);
                const lift = state.selected ? SELECTED_LIFT_PX : 0;
                return (
                    <motion.div
                        key={card.id}
                        className="pk-hand__slot"
                        style={{ marginLeft: slot.offset, zIndex: state.selected ? 50 : index, visibility: hiddenIds.has(card.id) ? 'hidden' : 'visible' }}
                        initial={false}
                        animate={{ rotate: state.selected ? 0 : slot.rotate, y: slot.y - lift }}
                        transition={transition}
                        {...dragHandleProps(card)}
                    >
                        <PdCard
                            view={view}
                            card={card}
                            size={size}
                            selected={state.selected}
                            targetable={state.targetable}
                            className={state.dimmed ? 'pd-dimmed' : ''}
                            onTap={() => onTap(card)}
                            {...dropTargetProps(cardKey(card.id))}
                        />
                    </motion.div>
                );
            })}
        </div>
    );
}
