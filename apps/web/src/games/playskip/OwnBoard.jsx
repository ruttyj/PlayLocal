// Your side of the table: your stock (top card face up, count loud) and your four discard piles,
// each with its top few cards cascaded so you can plan. The stock top and each discard top are
// selectable (or draggable) when legalMoves offer them; a selected hand card makes the discard
// piles glow.
import { Card, dropTargetProps, useZoneAnchor } from '@play/ui-kit';
import { faceOf } from './faces.js';
import { isLowStock, landedCards } from './tableModel.js';

// More than this many cards in a discard pile shows a "+N" badge instead of more cascade.
const MAX_CASCADE = 3;

/** The class that hints a card can go onto a build pile, before anything is selected. */
function playableClass(cardId, targeting) {
    const isHinted = targeting.selectedCardId === null && targeting.buildable.has(cardId);
    return isHinted ? 'pc-playable' : '';
}

function OwnStock({ stock, definitions, targeting, dragHandleProps }) {
    const anchorRef = useZoneAnchor(stock.zoneId);
    const top = stock.top;

    let card;
    if (stock.count === 0 || !top) {
        card = <span className="pc-discard__empty" style={{ '--w': 'var(--pc-stock-w)' }} />;
    } else {
        const isSource = targeting.isSource(top.id);
        card = (
            <Card
                face={faceOf(top, definitions)}
                data-card-id={top.id}
                size="md"
                style={{ '--w': 'var(--pc-stock-w)' }}
                className={playableClass(top.id, targeting)}
                selected={targeting.selectedCardId === top.id}
                onTap={isSource ? () => targeting.tapCard(top.id) : undefined}
                {...dragHandleProps(top.id)}
            />
        );
    }

    return (
        <div className="pc-stock">
            <span className="pc-label">Stock</span>
            <div ref={anchorRef} className="relative" data-zone-id={stock.zoneId}>
                {card}
                <span
                    className="pc-count"
                    data-mine=""
                    data-low={isLowStock(stock.count) ? '' : undefined}
                    aria-label={`${stock.count} left in your stock`}
                >
                    {stock.count}
                </span>
            </div>
        </div>
    );
}

function CascadeCard({ card, index, isTop, definitions, targeting, isInteractive, dragHandleProps }) {
    const canSelect = isTop && isInteractive && targeting.isSource(card.id);
    return (
        <Card
            face={faceOf(card, definitions)}
            data-card-id={card.id}
            size="sm"
            className={`pc-discard__card ${isTop ? playableClass(card.id, targeting) : ''}`.trim()}
            style={{ top: `calc(${index} * var(--pc-cascade))`, zIndex: index, '--w': 'var(--pc-discard-w)' }}
            selected={isTop && targeting.selectedCardId === card.id}
            onTap={canSelect ? () => targeting.tapCard(card.id) : undefined}
            {...(canSelect ? dragHandleProps(card.id) : undefined)}
        />
    );
}

function OwnDiscardPile({ pile, definitions, inFlight, targeting, dragHandleProps }) {
    const anchorRef = useZoneAnchor(pile.zoneId);
    const cards = landedCards(pile.cards, inFlight);
    const shown = cards.slice(-MAX_CASCADE);
    const notShown = cards.length - shown.length;
    const isTarget = targeting.targets.has(pile.zoneId);
    const height = `calc(var(--w) * 1.4 + ${Math.max(shown.length - 1, 0)} * var(--pc-cascade))`;

    const content = (
        <>
            {shown.length === 0 && <span className="pc-discard__empty" />}
            {shown.map((card, index) => (
                <CascadeCard
                    key={card.id}
                    card={card}
                    index={index}
                    isTop={index === shown.length - 1}
                    definitions={definitions}
                    targeting={targeting}
                    isInteractive={!isTarget}
                    dragHandleProps={dragHandleProps}
                />
            ))}
            {notShown > 0 && <span className="pc-discard__more">+{notShown}</span>}
        </>
    );

    if (isTarget) {
        return (
            <button
                ref={anchorRef}
                type="button"
                className="pc-discard"
                data-targetable=""
                data-zone-id={pile.zoneId}
                {...dropTargetProps(pile.zoneId)}
                style={{ height }}
                aria-label={`Discard onto pile ${pile.pileNumber} and end your turn`}
                onClick={() => targeting.tapZone(pile.zoneId)}
            >
                {content}
            </button>
        );
    }
    return (
        <div ref={anchorRef} className="pc-discard" data-zone-id={pile.zoneId} style={{ height }} role="group" aria-label={`Your discard pile ${pile.pileNumber}`}>
            {content}
        </div>
    );
}

/**
 * props: board (tableModel.readOwnBoard), definitions, inFlight, targeting (useTargeting),
 * dragHandleProps(cardId) (props that let a selectable card be dragged, or undefined)
 */
export function OwnBoard({ board, definitions, inFlight, targeting, dragHandleProps }) {
    return (
        <section className="pc-board" aria-label="Your stock and discard piles">
            <OwnStock stock={board.stock} definitions={definitions} targeting={targeting} dragHandleProps={dragHandleProps} />
            <div className="pc-board__discards">
                <span className="pc-label">Your discards</span>
                <div className="pc-board__piles">
                    {board.discards.map((pile) => (
                        <OwnDiscardPile key={pile.zoneId} pile={pile} definitions={definitions} inFlight={inFlight} targeting={targeting} dragHandleProps={dragHandleProps} />
                    ))}
                </div>
            </div>
        </section>
    );
}
