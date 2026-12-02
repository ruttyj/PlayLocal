// The opponents along the top (D1 option A): each one's avatar (with the turn ring when it is
// their turn), their stock top and count (red when low: the race), and their discard tops.
// Every pile is a flight anchor, and the avatar is their seat anchor, so a card drawn into a
// hand nobody else sees flies to its owner.
import { Avatar, Card, TurnTimerRing, useZoneAnchor } from '@play/ui-kit';
import { faceOf, isWildCard, shortLabel } from './faces.js';
import { isLowStock, landedCards } from './tableModel.js';

/** How the strip lays out for this many opponents: columns, card size and mini tiles. */
function stripLayout(count) {
    if (count === 1) {
        return { columns: 1, cardSize: 'sm', useMiniTiles: false, isDense: false };
    }
    if (count === 2) {
        return { columns: 2, cardSize: 'xs', useMiniTiles: true, isDense: false };
    }
    return { columns: 3, cardSize: 'xs', useMiniTiles: true, isDense: true };
}

function StockCount({ count }) {
    return (
        <span className="pc-count" data-low={isLowStock(count) ? '' : undefined} aria-hidden="true">
            {count}
        </span>
    );
}

function OpponentStock({ stock, definitions, cardSize }) {
    const anchorRef = useZoneAnchor(stock.zoneId);
    let card;
    if (stock.count === 0) {
        card = <span className="pk-empty-slot" data-size={cardSize} />;
    } else {
        card = <Card face={faceOf(stock.top, definitions)} size={cardSize} />;
    }

    return (
        <div ref={anchorRef} className="pc-stock" aria-label={`Stock, ${stock.count} left`} role="group">
            {card}
            {stock.count > 0 && <StockCount count={stock.count} />}
        </div>
    );
}

function MiniTile({ card, definitions }) {
    if (!card) {
        return <span className="pc-mini" data-empty="" />;
    }
    const tone = isWildCard(card, definitions) ? '#6f58ff' : undefined;
    return (
        <span className="pc-mini" style={tone ? { '--set': tone } : undefined}>
            {shortLabel(card, definitions)}
        </span>
    );
}

function OpponentDiscard({ pile, definitions, inFlight, layout }) {
    const anchorRef = useZoneAnchor(pile.zoneId);
    const top = landedCards(pile.cards, inFlight).at(-1) ?? null;

    let content;
    if (layout.useMiniTiles) {
        content = <MiniTile card={top} definitions={definitions} />;
    } else if (top) {
        content = <Card face={faceOf(top, definitions)} size={layout.cardSize} />;
    } else {
        content = <span className="pk-empty-slot" data-size={layout.cardSize} />;
    }

    return (
        <span ref={anchorRef} aria-label={top ? `Discard ${pile.pileNumber}: ${shortLabel(top, definitions)}` : `Discard ${pile.pileNumber}: empty`}>
            {content}
        </span>
    );
}

function OpponentAvatar({ opponent, isTurn }) {
    const seatRef = useZoneAnchor(`seat:${opponent.seat}`);
    const avatar = <Avatar name={opponent.name} color={opponent.color} size="sm" offline={!opponent.online} />;
    return <span ref={seatRef}>{isTurn ? <TurnTimerRing progress={1}>{avatar}</TurnTimerRing> : avatar}</span>;
}

function OpponentPanel({ opponent, isTurn, definitions, inFlight, layout }) {
    const description = `${opponent.name}${isTurn ? ', playing now' : ''}: ${opponent.stock.count} in stock, ${opponent.handCount} in hand`;
    return (
        <section
            className="pc-opp"
            data-turn={isTurn ? '' : undefined}
            data-offline={opponent.online ? undefined : ''}
            aria-label={description}
        >
            <div className="pc-opp__head">
                <OpponentAvatar opponent={opponent} isTurn={isTurn} />
                <span className="pc-opp__name">{opponent.name}</span>
                <span className="pc-opp__hand" title="Cards in hand">
                    <span className="pc-deck__back" aria-hidden="true" /> {opponent.handCount}
                </span>
            </div>
            <div className="pc-opp__body">
                <OpponentStock stock={opponent.stock} definitions={definitions} cardSize={layout.cardSize} />
                <div className="pc-opp__discards">
                    {opponent.discards.map((pile) => (
                        <OpponentDiscard key={pile.zoneId} pile={pile} definitions={definitions} inFlight={inFlight} layout={layout} />
                    ))}
                </div>
            </div>
        </section>
    );
}

/** props: opponents (tableModel.readOpponents), turnSeat, definitions, inFlight */
export function OpponentStrip({ opponents, turnSeat, definitions, inFlight }) {
    if (opponents.length === 0) {
        return null;
    }

    const layout = stripLayout(opponents.length);
    return (
        <div className="pc-opponents" data-dense={layout.isDense ? '' : undefined} style={{ '--pc-opp-cols': layout.columns }}>
            {opponents.map((opponent) => (
                <OpponentPanel
                    key={opponent.seat}
                    opponent={opponent}
                    isTurn={opponent.seat === turnSeat}
                    definitions={definitions}
                    inFlight={inFlight}
                    layout={layout}
                />
            ))}
        </div>
    );
}
