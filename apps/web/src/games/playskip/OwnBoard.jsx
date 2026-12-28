// Your side of the table: your stock in its gold frame (StockPile.jsx) and your discard piles,
// each with its top few cards cascaded so you can plan. The stock top and each discard top are
// selectable (or draggable) when legalMoves offer them; a selected hand card makes the discard
// piles glow.
import { Card, dropTargetProps, useZoneAnchor } from '@play/ui-kit';
import { faceOf } from './faces.js';
import { StockPile } from './StockPile.jsx';
import { cascadeOf, landedCards } from './tableModel.js';

/** The class that hints a card can go onto a build pile, before anything is selected. */
function playableClass(cardId, targeting) {
    const isHinted = targeting.selectedCardId === null && targeting.buildable.has(cardId);
    return isHinted ? 'pc-playable' : '';
}

function OwnStock({ stock, mySeat, run, definitions, targeting, dragHandleProps }) {
    const top = stock.top;

    let card;
    if (stock.count === 0) {
        card = <span className="pc-discard__empty" style={{ '--w': 'var(--pc-stock-w)' }} />;
    } else if (!top) {
        // The top card is on its way to a pile, and the server hasn't said what the next one is.
        card = <Card face={null} size="md" style={{ '--w': 'var(--pc-stock-w)' }} />;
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
        <StockPile stock={stock} seat={mySeat} run={run} label="Your stock" isMine>
            {card}
        </StockPile>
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
    const { shown, notShown } = cascadeOf(cards);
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
            {notShown > 0 && (
                <span className="pc-discard__count">
                    {cards.length}
                    <span className="sr-only"> cards</span>
                </span>
            )}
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
                onClick={() => targeting.tapPlace(pile.zoneId)}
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
 * props: board (tableModel.readOwnBoard), mySeat, run (hooks.js useStreak), definitions, inFlight,
 * targeting (useTargeting), dragHandleProps(cardId) (props that let a selectable card be dragged, or undefined)
 */
export function OwnBoard({ board, mySeat, run, definitions, inFlight, targeting, dragHandleProps }) {
    return (
        <section className="pc-board" aria-label="Your stock and discard piles">
            <OwnStock stock={board.stock} mySeat={mySeat} run={run} definitions={definitions} targeting={targeting} dragHandleProps={dragHandleProps} />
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
