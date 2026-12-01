// A player's row of cards: sorted for reading, each card a flight anchor ('card:<id>') so a drawn
// card lands in its own slot, cards still in flight left out, a bust's pair ringed red. Also the
// card drawn in flight, which turns face up on the way.
import { Card, cardWidths, useZoneAnchor } from '@play/ui-kit';
import { faceForKey } from './faces.jsx';
import { orderLine, repeatedNumberIds } from './model.js';

/** The flight anchor id for one card on the table. */
export function cardAnchorId(cardId) {
    return `card:${cardId}`;
}

function CardSlot({ card, definitions, size, isRepeat, isSource }) {
    const anchorRef = useZoneAnchor(cardAnchorId(card.id));
    return (
        <div ref={anchorRef} className="pf-slot" data-repeat={isRepeat ? '' : undefined} data-source={isSource ? '' : undefined}>
            <Card face={faceForKey(card.key, definitions)} size={size} />
        </div>
    );
}

/**
 * props:
 *   cards         [{ id, key }] as the view lists them
 *   definitions   view.definitions
 *   size          a Card size
 *   hidden        Set of card ids not to draw yet (still flying in)
 *   showRepeats   ring the repeated numbers (a busted line)
 *   sourceCardId  the card a choice is about, lifted
 *   emptyText     shown when there is nothing to draw
 */
export function LineCards({ cards, definitions, size, hidden, showRepeats = false, sourceCardId = null, emptyText = '' }) {
    const shown = orderLine(cards, definitions).filter((card) => !hidden?.has(card.id));
    let repeats = new Set();
    if (showRepeats) {
        repeats = repeatedNumberIds(shown, definitions);
    }

    return (
        <div className="pf-cards" style={{ '--cw': `${cardWidths[size]}px` }}>
            {shown.length === 0 && emptyText && <span className="pf-empty">{emptyText}</span>}
            {shown.map((card) => (
                <CardSlot
                    key={card.id}
                    card={card}
                    definitions={definitions}
                    size={size}
                    isRepeat={repeats.has(card.id)}
                    isSource={card.id === sourceCardId}
                />
            ))}
        </div>
    );
}

/**
 * The card drawn in a flight (useZoneTransitions renderCard). A card coming off the deck
 * (`drawnIds` has it) turns face up on its way; one moving between face-up places (a spent
 * Lifeline going to the discard pile) stays face up. A card the client can't name flies face down.
 */
export function renderFlightCard(flight, size, { cardKeys, definitions, drawnIds }) {
    const key = flight.cardId === null ? null : cardKeys.get(flight.cardId);
    const face = key ? faceForKey(key, definitions) : null;
    if (!face) {
        return <Card face={null} size={size} />;
    }
    if (!drawnIds.has(flight.cardId)) {
        return <Card face={face} size={size} />;
    }
    return (
        <div className="pf-flip">
            <Card face={face} size={size} />
            <div className="pf-flip__back">
                <Card face={null} size={size} />
            </div>
        </div>
    );
}
