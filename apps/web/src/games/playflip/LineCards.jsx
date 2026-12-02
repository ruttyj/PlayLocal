// A player's row of cards: sorted for reading, overlapping only when out of room (ui-kit CardRow),
// each card its own flight anchor so a drawn card lands in its own slot, a bust's pair ringed
// red. A card still in flight keeps its slot but isn't drawn until it lands. Also the card drawn
// in flight, which turns face up on the way.
import { Card, CardRow, TurningCard, useCardAnchor } from '@play/ui-kit';
import { faceForKey } from './faces.jsx';
import { orderLine, repeatedNumberIds } from './model.js';

/** One card in a line, registered as the anchor its flight lands on. */
function LineCard({ card, definitions, size, isHidden, isRepeat, isSource }) {
    const anchorRef = useCardAnchor(card.id);
    const classes = [];
    if (isRepeat) {
        classes.push('pf-card--repeat');
    }
    if (isSource) {
        classes.push('pf-card--source');
    }

    return (
        <Card
            ref={anchorRef}
            face={faceForKey(card.key, definitions)}
            size={size}
            className={classes.join(' ')}
            style={{ visibility: isHidden ? 'hidden' : 'visible' }}
        />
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
    const ordered = orderLine(cards, definitions);
    const isEveryCardHidden = ordered.every((card) => hidden?.has(card.id));
    let repeats = new Set();
    if (showRepeats) {
        repeats = repeatedNumberIds(ordered.filter((card) => !hidden?.has(card.id)), definitions);
    }

    return (
        <div className="relative min-w-0">
            {isEveryCardHidden && emptyText && <span className="pf-empty">{emptyText}</span>}
            <CardRow size={size}>
                {ordered.map((card) => (
                    <LineCard
                        key={card.id}
                        card={card}
                        definitions={definitions}
                        size={size}
                        isHidden={Boolean(hidden?.has(card.id))}
                        isRepeat={repeats.has(card.id)}
                        isSource={card.id === sourceCardId}
                    />
                ))}
            </CardRow>
        </div>
    );
}

/**
 * The card drawn in a flight (useZoneTransitions renderCard). A card coming off the deck turns
 * face up on its way; one moving between face-up places (a spent Lifeline going to the discard
 * pile) stays face up. A card the client can't name flies face down.
 */
export function renderFlightCard(flight, size, { cardKeys, definitions }) {
    const key = flight.cardId === null ? null : cardKeys.get(flight.cardId);
    const face = key ? faceForKey(key, definitions) : null;
    if (flight.fromZoneId === 'deck') {
        return <TurningCard face={face} size={size} />;
    }
    return <Card face={face} size={size} />;
}
