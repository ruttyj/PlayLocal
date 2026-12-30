// Reading PlaySkip's view (games/playskip/src/view.js) into what the table draws. Pure, so it
// is tested without React.
//
// The view's zones, as core's ZoneLayout sends them:
//   deck                 { count }
//   build:1 .. build:4   { count, cards }            cards bottom first; special cards carry playedAs
//   hand:<seat>          { count, cards } for the viewer, { count } for everyone else
//   stock:<seat>         { count, top }              top: the face-up top card, or null
//   discard:<seat>:1..   { count, cards }            as many as the host chose for the match
// Player ids are seat numbers, in turn order in view.players.
import { TOP_NUMBER, definitionPlayed, playResult, specialLabel } from '@play/game-playskip/special-cards';
import { cardWord, numberOf } from './faces.js';

const BUILD_PILE_NUMBERS = [1, 2, 3, 4];
// How many characters of names the turn bar has room for on a small phone, upright or on its side.
const TURN_BAR_NAMES_LENGTH = 15;

// A stock this small or smaller heats up for everyone: the race is close (D1, stockPile.js).
export const LOW_STOCK = 3;

// --- Zone ids -----------------------------------------------------------------

export function buildZoneId(pileNumber) {
    return `build:${pileNumber}`;
}

export function handZoneId(seat) {
    return `hand:${seat}`;
}

export function stockZoneId(seat) {
    return `stock:${seat}`;
}

export function discardZoneId(seat, pileNumber) {
    return `discard:${seat}:${pileNumber}`;
}

// --- Zones --------------------------------------------------------------------

/** The cards of a zone the viewer sees in full, bottom first; [] for a hidden or missing zone. */
export function cardsIn(view, zoneId) {
    return view?.zones?.[zoneId]?.cards ?? [];
}

/** '1 card', '3 cards'. */
export function countCards(count) {
    return count === 1 ? '1 card' : `${count} cards`;
}

export function countOf(view, zoneId) {
    return view?.zones?.[zoneId]?.count ?? 0;
}

/** A stock pile: { zoneId, count, top } with top the face-up card or null. */
export function readStock(view, seat) {
    const zoneId = stockZoneId(seat);
    return { zoneId, count: countOf(view, zoneId), top: view?.zones?.[zoneId]?.top ?? null };
}

/** A player's discard piles, as many as the view has: [{ pileNumber, zoneId, count, cards }]. */
export function readDiscards(view, seat) {
    const piles = [];
    for (let pileNumber = 1; view?.zones?.[discardZoneId(seat, pileNumber)]; pileNumber += 1) {
        const zoneId = discardZoneId(seat, pileNumber);
        piles.push({ pileNumber, zoneId, count: countOf(view, zoneId), cards: cardsIn(view, zoneId) });
    }
    return piles;
}

/**
 * The four build piles: [{ pileNumber, zoneId, value, needs, cards }]. value is the number the
 * pile has reached (0 empty); the view gives it, and the card count is the fallback.
 */
export function readBuildPiles(view) {
    const piles = [];
    for (const pileNumber of BUILD_PILE_NUMBERS) {
        const zoneId = buildZoneId(pileNumber);
        const fromView = view?.buildPiles?.find((pile) => pile.buildPile === pileNumber);
        const value = fromView?.value ?? countOf(view, zoneId);
        piles.push({ pileNumber, zoneId, value, needs: value + 1, cards: cardsIn(view, zoneId) });
    }
    return piles;
}

/**
 * The number the next card on a build pile counts from. A full pile shows its 12 until the server has
 * cleared it (onTheirWay.js), and the next card starts a new one.
 */
export function countsFrom(pile) {
    return pile.value % TOP_NUMBER;
}

/** What a build pile says under it: 'next 5', 'next 12 · clears', '12 · clears' when full, or 'empty · next 1'. */
export function buildHint(value) {
    if (value === 0) {
        return 'empty · next 1';
    }
    if (value === 11) {
        return 'next 12 · clears';
    }
    if (value === TOP_NUMBER) {
        return '12 · clears';
    }
    return `next ${value + 1}`;
}

/** A play on a pile at `from` as a sentence: 'next 5', '+2 makes it 1 · clears', '−1 empties it'. label is null for a number. */
function describePlay(from, label, { value, isComplete }) {
    if (label === null) {
        return buildHint(from);
    }

    const clears = isComplete ? ' · clears' : '';
    if (value === 0) {
        return from === 0 ? `${label} leaves it empty` : `${label} empties it`;
    }
    if (value === TOP_NUMBER) {
        return `${label} makes 12${clears}`;
    }
    return `${label} makes it ${value}${clears}`;
}

/**
 * What the selected card would make of a build pile it fits: { value, isComplete, label, text }. value
 * is where the pile would be (12 when it lands on a full pile, 0 when it is emptied) and isComplete
 * whether it clears; both come from the game's own playResult. label is the card as it is played,
 * '−2' for a ±2 whose move has the operation MINUS (as '÷2' for a ×÷2), or null for a number. text says it all as a
 * sentence.
 */
export function previewPlay(pile, card, definitions, operation) {
    const from = countsFrom(pile);
    const definition = definitionPlayed(definitions[card.key], operation);
    const result = playResult(from, definition);
    const label = definition.operation ? specialLabel(definition) : null;
    return { ...result, label, text: describePlay(from, label, result) };
}

/**
 * The number a build pile shows while cards are still flying to it: what the top card that has
 * landed (landedCards) counts as.
 */
export function landedValue(pile, landed, definitions) {
    if (landed.length === pile.cards.length) {
        return pile.value;
    }
    const top = landed.at(-1);
    if (!top) {
        return 0;
    }
    return top.playedAs ?? numberOf(top, definitions);
}

/**
 * The cards still to draw while some are in flight: the zone's cards without the ones on top
 * that haven't landed yet, so a pile shows the card underneath until the flying one arrives.
 */
export function landedCards(cards, inFlight) {
    let end = cards.length;
    while (end > 0 && inFlight?.has(cards[end - 1].id)) {
        end -= 1;
    }
    return cards.slice(0, end);
}

// More cards than this in a discard pile, and a badge says how many there are instead of more
// cascade. Just the number, as on a stock pile: a "+2" there would look like a card.
const MAX_CASCADE = 3;

/** The part of a discard pile to draw cascaded: { shown: its top cards, bottom first, notShown: how many are under them }. */
export function cascadeOf(cards) {
    const shown = cards.slice(-MAX_CASCADE);
    return { shown, notShown: cards.length - shown.length };
}

// --- Players ------------------------------------------------------------------

/**
 * The other seats in the order they play after mySeat: [1, 2, 3, 4] after 2 -> [3, 4, 1].
 * Every seat, in order, when mySeat isn't playing.
 */
export function seatsAfter(order, mySeat) {
    const myIndex = order.indexOf(mySeat);
    const rotated = [...order.slice(myIndex + 1), ...order.slice(0, myIndex + 1)];
    return rotated.filter((seat) => seat !== mySeat);
}

/**
 * The other players in the order they play after the viewer, each with what the table shows of
 * them: [{ ...player, seat, stock, discards, handCount }]. `players` are the shell's
 * [{ seat, name, color, online, isMe }]; a seat in the view without one gets a plain name.
 */
export function readOpponents(view, players, mySeat) {
    const order = view?.players ?? players.map((player) => player.seat);

    const opponents = [];
    for (const seat of seatsAfter(order, mySeat)) {
        const player = players.find((candidate) => candidate.seat === seat) ?? { seat, name: `Seat ${seat}`, online: true };
        opponents.push({
            ...player,
            seat,
            stock: readStock(view, seat),
            discards: readDiscards(view, seat),
            handCount: countOf(view, handZoneId(seat)),
        });
    }
    return opponents;
}

/** The viewer's own side: { stock, discards, hand } (hand: the cards, bottom first). */
export function readOwnBoard(view, mySeat) {
    return {
        stock: readStock(view, mySeat),
        discards: readDiscards(view, mySeat),
        hand: cardsIn(view, handZoneId(mySeat)),
    };
}

/** The display name for a seat, 'You' for the viewer. */
export function nameOf(players, seat, mySeat) {
    if (seat === mySeat) {
        return 'You';
    }
    return players.find((player) => player.seat === seat)?.name ?? `Seat ${seat}`;
}

/** ['Mia'] -> 'Mia', ['Mia', 'Jo', 'You'] -> 'Mia, Jo and You' */
function joinNames(names) {
    if (names.length === 1) {
        return names[0];
    }
    return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

// --- Undo ---------------------------------------------------------------------
// view.undoRequest is null, or the play somebody asks to take back:
// { playerId, card: { id, key }, buildPile, approvedBy: [seat], waitingFor: [seat] }
// For a discard it has discardPile instead of buildPile, and the next player is on turn already.

/** Whether an undo (view.undoRequest or the playUndone event) is about a discard. */
export function isAboutDiscard(undo) {
    return undo.discardPile !== undefined;
}

/**
 * What the players still to answer are asked: 'Hana wants to take back the ×2 from pile 3', or
 * '... from their discard pile'.
 */
export function undoQuestion(undoRequest, players, mySeat, definitions) {
    const place = isAboutDiscard(undoRequest) ? 'their discard pile' : `pile ${undoRequest.buildPile}`;
    const name = nameOf(players, undoRequest.playerId, mySeat);
    return `${name} wants to take back the ${cardWord(undoRequest.card, definitions)} from ${place}`;
}

function namesToAnswer({ waitingFor }, players, mySeat) {
    return joinNames(waitingFor.map((seat) => nameOf(players, seat, mySeat)));
}

/**
 * The line in the turn bar of the player asking: 'Waiting for Gus and Jo', or 'Waiting for 5 players' when
 * the names would be cut off, because then not every answer would change what the line shows.
 */
export function undoWaitingLine(undoRequest, players, mySeat) {
    const count = undoRequest.waitingFor.length;
    const names = namesToAnswer(undoRequest, players, mySeat);
    if (count > 1 && names.length > TURN_BAR_NAMES_LENGTH) {
        return `Waiting for ${count} players`;
    }
    return `Waiting for ${names}`;
}

/** What the others read meanwhile: the player asking, and those who have approved. */
export function undoWaitingText(undoRequest, players, mySeat, turnSeat) {
    const names = namesToAnswer(undoRequest, players, mySeat);
    const isAsking = undoRequest.playerId === mySeat;
    const waiting = isAsking ? `Waiting for ${names} to approve.` : `You approved. Waiting for ${names}.`;
    if (turnSeat === mySeat) {
        return `${waiting} Playing on drops the request.`;
    }
    if (isAsking) {
        return `${waiting} The discard stands if ${nameOf(players, turnSeat, mySeat)} plays on.`;
    }
    return waiting;
}

// --- Outcome ------------------------------------------------------------------

/**
 * The banner for a finished match, or null while it is on: { title, detail, isWin }.
 * outcome: { winners: [seat], scores: { seat: stock cards left } }. A winner with an empty
 * stock won the race; otherwise the match was blocked and the fewest stock cards won.
 */
export function outcomeSummary(outcome, players, mySeat) {
    if (!outcome) {
        return null;
    }

    const winners = outcome.winners ?? [];
    if (winners.length === 0) {
        return { title: 'No winner', detail: 'The match ended without a winner.', isWin: false };
    }

    const isWin = winners.includes(mySeat);
    const emptiedStock = outcome.scores?.[winners[0]] === 0;
    if (emptiedStock && isWin) {
        return { title: 'You win!', detail: 'You emptied your stock first.', isWin };
    }
    if (emptiedStock) {
        const name = nameOf(players, winners[0], mySeat);
        return { title: `${name} wins`, detail: `${name} emptied their stock first.`, isWin };
    }

    const names = winners.map((seat) => nameOf(players, seat, mySeat));
    return {
        title: 'Stalemate',
        detail: `Nobody could play on. Fewest stock cards left: ${joinNames(names)}.`,
        isWin,
    };
}
