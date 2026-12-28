// The opponents along the top (D1 option A): each one's avatar (with the turn ring when it is
// their turn), their stock pile (StockPile.jsx: the race), and their discard piles, cascaded like yours.
// Every pile is a flight anchor, and the avatar is their seat anchor, so a card drawn into a
// hand nobody else sees flies to its owner.
import { Avatar, Card, describeFace, useMediaQuery, useZoneAnchor } from '@play/ui-kit';
import { faceOf, shortLabel } from './faces.js';
import { StockPile } from './StockPile.jsx';
import { cascadeOf, landedCards } from './tableModel.js';

// On a narrower card than this, the number and both corners run into each other.
const MIN_WIDE_CARD = 26;
// playskip.css puts the table in two columns here, so two panels share half the screen.
const SIDEWAYS_PHONE_QUERY = '(orientation: landscape) and (max-height: 520px)';

/**
 * How the strip lays out for this many opponents: columns, card size, mini tiles, and dense panels,
 * which give the discard piles a row of their own. The desktop layout has room for everyone side by
 * side with real cards (sized by --pc-opp-w), unless more piles than usual make those too narrow.
 */
function stripLayout(count, hasManyPiles, isSidewaysPhone, wideCardWidth) {
    if (wideCardWidth !== null) {
        const isTooNarrow = hasManyPiles && wideCardWidth < MIN_WIDE_CARD;
        if (isTooNarrow) {
            return { columns: count, cardSize: 'xs', useMiniTiles: true, isDense: true };
        }
        return { columns: count, cardSize: 'sm', useMiniTiles: false, isDense: false };
    }
    if (count === 1) {
        return { columns: 1, cardSize: 'sm', useMiniTiles: false, isDense: false };
    }
    if (count === 2) {
        return { columns: 2, cardSize: 'xs', useMiniTiles: true, isDense: hasManyPiles || isSidewaysPhone };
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
    const face = faceOf(card, definitions);
    const position = { top: `calc(${index} * var(--opp-cascade))`, zIndex: index };
    if (useMiniTiles) {
        return (
            <span className="pc-mini pc-opp-discard__card" data-buried={isTop ? undefined : ''} style={{ ...position, '--set': face.tone }}>
                {shortLabel(card, definitions)}
            </span>
        );
    }
    // The corners are bigger here, and a special card's (×12) would print over its label.
    return <Card face={{ ...face, label: undefined }} size="sm" className="pc-opp-discard__card" style={position} />;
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
    const cards = landedCards(pile.cards, inFlight);
    const cascade = cascadeOf(cards);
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
            {notShown > 0 && <span className="pc-discard__count">{cards.length}</span>}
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

/**
 * props: opponents (tableModel.readOpponents), turnSeat, definitions, inFlight, run (hooks.js useStreak),
 * hasManyPiles (more discard piles each than the usual four), wideCardWidth (px in the desktop layout, else null)
 */
export function OpponentStrip({ opponents, turnSeat, definitions, inFlight, run, hasManyPiles, wideCardWidth }) {
    const isSidewaysPhone = useMediaQuery(SIDEWAYS_PHONE_QUERY);
    if (opponents.length === 0) {
        return null;
    }

    const layout = stripLayout(opponents.length, hasManyPiles, isSidewaysPhone, wideCardWidth);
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
