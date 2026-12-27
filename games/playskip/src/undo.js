import { EventLog } from '@play/core';
import { buildPileZoneId, hasNoNumber } from './table.js';

// Taking back a play. On their turn a player may ask to take back their last play. Once every other
// player has approved it is undone, and the play before it can be asked about next. One "no" and
// the play stands, with every play before it. The request holds nothing up: playing another card,
// discarding or ending the turn drops it, and then the play stands too.
//
// Only a play that showed nobody a new card can go back. A play from the stock pile turns its next
// card over, and a refilled hand draws from the deck, so those plays and all before them stand.
//
// The turn (turns.js) holds:
//   undoablePlays  the plays that can still go back, oldest first, as recordPlay made them
//   undoRequest    { approvedBy: [playerId] } while the last of them is being asked about, else null

// --- Reading ----------------------------------------------------------

const lastPlay = (state) => {
    return state.turn.undoablePlays.at(-1) ?? null;
};

// The players the open request still waits for; [] when none is open.
const playersToAnswer = (state) => {
    const { playerId: askerId, undoRequest } = state.turn;
    if (undoRequest === null) {
        return [];
    }
    return state.players.filter(playerId => playerId !== askerId && !undoRequest.approvedBy.includes(playerId));
};

// The open request as everyone sees it, or null. The card was played face up, so naming it gives
// nothing away, even when it has been shuffled into the deck since.
const viewUndoRequest = (state) => {
    const { playerId, undoRequest } = state.turn;
    if (undoRequest === null) {
        return null;
    }

    const { cardId, buildPile } = lastPlay(state);
    const { key } = state.cards.get(cardId);
    return {
        playerId,
        card: { id: cardId, key },
        buildPile,
        approvedBy: [...undoRequest.approvedBy],
        waitingFor: playersToAnswer(state),
    };
};

// --- Changing ---------------------------------------------------------

// How the table lies before a play, for undoLastPlay. Call it before the card moves.
//   cardsAfter    the cards after it in its hand, so that it can go back to its own place there
//   pileCards     the build pile's cards, bottom first, and what each counts as
//   madeProgress  the turn's
const recordPlay = (state, cardId, buildPile) => {
    const fromZoneId = state.zones.whereIs(cardId);
    const fromCardIds = state.zones.cardsIn(fromZoneId);

    const pileCards = [];
    for (const pileCardId of state.zones.cardsIn(buildPileZoneId(buildPile))) {
        const { playedAs } = state.cards.get(pileCardId).state;
        pileCards.push({ cardId: pileCardId, playedAs });
    }

    return {
        cardId,
        buildPile,
        fromZoneId,
        cardsAfter: fromCardIds.slice(fromCardIds.indexOf(cardId) + 1),
        pileCards,
        madeProgress: state.turn.madeProgress,
    };
};

// Puts everything back as it was before the last play. The deck keeps its order, without the cards
// that come out of it again.
const undoLastPlay = (state, events) => {
    const play = state.turn.undoablePlays.pop();
    const pileZoneId = buildPileZoneId(play.buildPile);
    const unreported = new EventLog();

    // The pile is in the deck when the play completed or emptied it.
    for (const { cardId, playedAs } of play.pileCards) {
        if (state.zones.whereIs(cardId) !== 'deck') {
            continue;
        }
        const pileCard = state.cards.get(cardId);
        if (hasNoNumber(pileCard)) {
            pileCard.state.playedAs = playedAs;
        }
        state.zones.move(cardId, pileZoneId, events);
    }

    const card = state.cards.get(play.cardId);
    if (hasNoNumber(card)) {
        card.state.playedAs = null;
    }
    // By way of the pile, because the card may be in the deck too: nobody but its owner would see
    // it go from there to the hand.
    state.zones.move(play.cardId, pileZoneId, unreported);
    state.zones.move(play.cardId, play.fromZoneId, events);
    for (const cardId of play.cardsAfter) {
        state.zones.move(cardId, play.fromZoneId, unreported);
    }

    state.turn.madeProgress = play.madeProgress;
    state.turn.undoRequest = null;
    events.emit('playUndone', { playerId: state.turn.playerId, cardId: play.cardId, buildPile: play.buildPile });
};

// Nothing played so far this turn can go back any more.
const forgetPlays = (state) => {
    state.turn.undoablePlays = [];
};

// The player has carried on without waiting for the answers.
const dropUndoRequest = (state, events) => {
    if (state.turn.undoRequest === null) {
        return;
    }
    state.turn.undoRequest = null;
    events.emit('undoDropped', { playerId: state.turn.playerId });
};

export {
    lastPlay,
    playersToAnswer,
    viewUndoRequest,
    recordPlay,
    undoLastPlay,
    forgetPlays,
    dropUndoRequest,
};
