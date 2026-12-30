// The viewer's plays that the server hasn't answered yet. The table draws each card where it was put and
// lets the viewer play on from there. Pure, so it is tested without React.
//
// What fits meanwhile is worked out here from the game's own rule, which can be wrong when the server
// refuses a play. So the moves made here only light up places: a command always comes from the server's
// legalMoves (hooks.js useCommandSender).
//
// plays: the moves the viewer made, oldest first (targeting.js says what a move is).
import { choicesOf, definitionPlayed, fitsPile, playResult } from '@play/game-playskip/special-cards';
import { countsFrom, handZoneId, readBuildPiles, readOwnBoard } from './tableModel.js';
import { movesBySource } from './targeting.js';

function isBuild(move) {
    return move.command.type === 'playCard';
}

// --- Drawing them -------------------------------------------------------------

function cardIn(zone, cardId) {
    if (zone.top?.id === cardId) {
        return zone.top;
    }
    return zone.cards?.find((card) => card.id === cardId) ?? null;
}

/** The zone without the card. The next stock card is unknown until the server turns it over. */
function without(zone, card) {
    if (!zone.cards) {
        return { ...zone, count: zone.count - 1, top: null };
    }
    return { ...zone, count: zone.count - 1, cards: zone.cards.filter((other) => other.id !== card.id) };
}

function withOnTop(zone, card) {
    // The shared Action pile shows only the most recent action.
    if (!zone.cards) {
        return { ...zone, count: zone.count + 1, top: card };
    }
    return { ...zone, count: zone.count + 1, cards: [...zone.cards, card] };
}

function withCardMoved(view, card, fromZoneId, toZoneId) {
    const zones = {
        ...view.zones,
        [fromZoneId]: without(view.zones[fromZoneId], card),
        [toZoneId]: withOnTop(view.zones[toZoneId], card),
    };
    return { ...view, zones };
}

/** What the build pile counts to with the card on it. */
function valueWith(view, card, { buildPile, operation }) {
    const pile = readBuildPiles(view).find(({ pileNumber }) => pileNumber === buildPile);
    const definition = definitionPlayed(view.definitions[card.key], operation);
    return playResult(countsFrom(pile), definition).value;
}

function withPlay(view, play) {
    const { command, source, targets } = play;
    const card = cardIn(view.zones[source.zoneId], source.cardId);
    // The server's view comes just before its answer, and has the play already.
    if (!card) {
        return view;
    }

    const [{ zoneId }] = targets;
    if (!isBuild(play)) {
        return withCardMoved(view, card, source.zoneId, zoneId);
    }

    const value = valueWith(view, card, command);
    const buildPiles = view.buildPiles.map((pile) => (pile.buildPile === command.buildPile ? { ...pile, value } : pile));
    return { ...withCardMoved(view, { ...card, playedAs: value }, source.zoneId, zoneId), buildPiles };
}

/** The view with these plays made. A pile they complete stays full, at 12. */
export function withPlays(view, plays) {
    let shown = view;
    for (const play of plays) {
        shown = withPlay(shown, play);
    }
    return shown;
}

// --- Playing on from there ----------------------------------------------------

/** The cards the viewer could play: [{ card, zoneId }] for the hand and the top of their stock and of each discard pile. */
function playableCards({ hand, stock, discards }, mySeat) {
    const cards = hand.map((card) => ({ card, zoneId: handZoneId(mySeat) }));
    if (stock.top) {
        cards.push({ card: stock.top, zoneId: stock.zoneId });
    }
    for (const { zoneId, cards: pileCards } of discards) {
        if (pileCards.length > 0) {
            cards.push({ card: pileCards.at(-1), zoneId });
        }
    }
    return cards;
}

/** The card's moves onto a build pile: none, one, or one for each way to play a ± or ×÷. */
function playsOnto(pile, { card, zoneId }, definitions) {
    const definition = definitions[card.key];
    if (!fitsPile(countsFrom(pile), definition)) {
        return [];
    }
    const operations = choicesOf(definition) ?? [undefined];
    return operations.map((operation) => ({
        command: { type: 'playCard', cardId: card.id, buildPile: pile.pileNumber, operation },
        source: { zoneId, cardId: card.id },
        targets: [{ zoneId: pile.zoneId }],
    }));
}

/** Only builds depend on the new pile values. Keep the server's actions and discards for cards still playable. */
function movesFrom(shown, bySource, mySeat) {
    const piles = readBuildPiles(shown);
    const moves = new Map();
    for (const playable of playableCards(readOwnBoard(shown, mySeat), mySeat)) {
        const cardId = playable.card.id;
        const plays = piles.flatMap((pile) => playsOnto(pile, playable, shown.definitions));
        const otherMoves = (bySource.get(cardId) ?? []).filter((move) => !isBuild(move));
        if (plays.length + otherMoves.length > 0) {
            moves.set(cardId, [...plays, ...otherMoves]);
        }
    }
    return moves;
}

/**
 * The moves to offer now, by the card they start with (targeting.js movesBySource): the server's or, while
 * plays are on their way, what fits after them. shown: withPlays(view, plays).
 */
export function movesToOffer(legalMoves, plays, shown, mySeat) {
    const bySource = movesBySource(legalMoves);
    if (plays.length === 0) {
        return bySource;
    }
    // A discard ends the turn. A Swap must wait for the server's redraw choices.
    if (plays.some((move) => !isBuild(move))) {
        return new Map();
    }
    return movesFrom(shown, bySource, mySeat);
}
