// The opponents along the top (D1 option A): each one's avatar (with the turn ring when it is
// their turn), their stock pile (StockPile.jsx: the race), and their discard piles, cascaded like yours.
// Every pile is a flight anchor, and the avatar is their seat anchor, so a card drawn into a
// hand nobody else sees flies to its owner.
import { Avatar, Card, describeFace, useZoneAnchor } from '@play/ui-kit';
import { cascadeFace, faceOf, isWildCard, shortLabel } from './faces.js';
import { StockPile } from './StockPile.jsx';
import { cascadeOf, landedCards } from './tableModel.js';

/**
 * How the strip lays out for this many opponents: columns, card size and mini tiles. The desktop
 * layout has room for everyone side by side with real cards (sized by --pc-opp-w).
 */
function stripLayout(count, isWide) {
    if (isWide) {
        return { columns: count, cardSize: 'sm', useMiniTiles: false, isDense: false };
    }
    if (count === 1) {
        return { columns: 1, cardSize: 'sm', useMiniTiles: false, isDense: false };
    }
    if (count === 2) {
        return { columns: 2, cardSize: 'xs', useMiniTiles: true, isDense: false };
    }
    return { columns: 3, cardSize: 'xs', useMiniTiles: true, isDense: true };
}

function OpponentStock({ stock, seat, run, definitions, cardSize }) {
    let card;
    if (stock.count === 0) {
        card = <span className="pk-empty-slot" data-size={cardSize} />;
    } else {
        card = <Card face={faceOf(stock.top, definitions)} size={cardSize} />;
    }

    return (
        <StockPile stock={stock} seat={seat} run={run}>
            {card}
        </StockPile>
    );
}

function EmptyDiscard({ useMiniTiles }) {
    if (useMiniTiles) {
        return <span className="pc-mini" data-empty="" />;
    }
    return <span className="pk-empty-slot" data-size="sm" />;
}

/** One card of an opponent's cascade; `index` is how many of the shown cards are under it. */
function DiscardCard({ card, index, isTop, definitions, useMiniTiles }) {
    const face = cascadeFace(card, definitions);
    const position = { top: `calc(${index} * var(--opp-cascade))`, zIndex: index };
    if (useMiniTiles) {
        return (
            <span className="pc-mini pc-opp-discard__card" data-buried={isTop ? undefined : ''} style={{ ...position, '--set': face.tone }}>
                {shortLabel(card, definitions)}
            </span>
        );
    }
    // The corners are bigger here, and a special card's (×12) would print over its 'Any pile'.
    const label = isWildCard(card, definitions) ? face.label : undefined;
    return <Card face={{ ...face, label }} size="sm" className="pc-opp-discard__card" style={position} />;
}

/** What a screen reader says for a pile, top card first: 'Discard 2: 7, on 5, 3 and 4 more'. */
function describeDiscard(pileNumber, { shown, notShown }, definitions) {
    if (shown.length === 0) {
        return `Discard ${pileNumber}: empty`;
    }

    const [top, ...under] = shown.map((card) => describeFace(faceOf(card, definitions))).reverse();
    let description = `Discard ${pileNumber}: ${top}`;
    if (under.length > 0) {
        description += `, on ${under.join(', ')}`;
    }
    if (notShown > 0) {
        description += ` and ${notShown} more`;
    }
    return description;
}

function OpponentDiscard({ pile, definitions, inFlight, useMiniTiles }) {
    const anchorRef = useZoneAnchor(pile.zoneId);
    const cascade = cascadeOf(landedCards(pile.cards, inFlight));
    const { shown, notShown } = cascade;

    return (
        <div
            ref={anchorRef}
            className="pc-opp-discard"
            data-mini={useMiniTiles ? '' : undefined}
            role="img"
            aria-label={describeDiscard(pile.pileNumber, cascade, definitions)}
        >
            {shown.length === 0 && <EmptyDiscard useMiniTiles={useMiniTiles} />}
            {shown.map((card, index) => (
                <DiscardCard
                    key={card.id}
                    card={card}
                    index={index}
                    isTop={index === shown.length - 1}
                    definitions={definitions}
                    useMiniTiles={useMiniTiles}
                />
            ))}
            {notShown > 0 && <span className="pc-discard__more">+{notShown}</span>}
        </div>
    );
}

function OpponentAvatar({ opponent }) {
    const seatRef = useZoneAnchor(`seat:${opponent.seat}`);
    const avatar = <Avatar name={opponent.name} color={opponent.color} size="sm" offline={!opponent.online} />;
    return <span ref={seatRef}>{avatar}</span>;
}

function OpponentPanel({ opponent, isTurn, run, definitions, inFlight, layout }) {
    const description = `${opponent.name}${isTurn ? ', playing now' : ''}: ${opponent.stock.count} in stock, ${opponent.handCount} in hand`;
    return (
        <section
            className="pc-opp"
            data-turn={isTurn ? '' : undefined}
            data-offline={opponent.online ? undefined : ''}
            aria-label={description}
        >
            <div className="pc-opp__head">
                <OpponentAvatar opponent={opponent} />
                <span className="pc-opp__name">{opponent.name}</span>
                <span className="pc-opp__hand" title="Cards in hand">
                    <span className="pc-deck__back" aria-hidden="true" /> {opponent.handCount}
                </span>
            </div>
            <div className="pc-opp__body">
                <OpponentStock stock={opponent.stock} seat={opponent.seat} run={run} definitions={definitions} cardSize={layout.cardSize} />
                <div className="pc-opp__discards">
                    {opponent.discards.map((pile) => (
                        <OpponentDiscard key={pile.zoneId} pile={pile} definitions={definitions} inFlight={inFlight} useMiniTiles={layout.useMiniTiles} />
                    ))}
                </div>
            </div>
        </section>
    );
}

/** props: opponents (tableModel.readOpponents), turnSeat, definitions, inFlight, isWide (the desktop layout), run (hooks.js useStreak) */
export function OpponentStrip({ opponents, turnSeat, definitions, inFlight, isWide, run }) {
    if (opponents.length === 0) {
        return null;
    }

    const layout = stripLayout(opponents.length, isWide);
    return (
        <div className="pc-opponents" data-dense={layout.isDense ? '' : undefined} data-single={opponents.length === 1 ? '' : undefined} style={{ '--pc-opp-cols': layout.columns }}>
            {opponents.map((opponent) => (
                <OpponentPanel
                    key={opponent.seat}
                    opponent={opponent}
                    isTurn={opponent.seat === turnSeat}
                    run={run}
                    definitions={definitions}
                    inFlight={inFlight}
                    layout={layout}
                />
            ))}
        </div>
    );
}
