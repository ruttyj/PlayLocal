import { EventLog } from '@play/core';
import { buildPileZoneId, handZoneId } from './table.js';

// Taking back a play or a discard. A player may ask to take back their last play, or the discard that
// ended their turn. Once every other player has approved it is undone, and the one before it can be
// asked about next. One "no" and it stands, with everything before it. The request holds nothing up:
// when the player on turn plays another card, discards or ends the turn, it is dropped.
//
// Only a play that showed nobody a new card can go back. A play from the stock pile turns its next
// card over, and a refilled hand draws from the deck, so those plays and all before them stand. A
// discard can go back although the next player has drawn, because only they have seen those cards:
// they go back on top of the deck in their old order. That is until the next player makes a move, or
// again once that move has itself been taken back.
//
// The turn (turns.js) holds:
//   undoablePlays  the plays that can still go back, oldest first, as recordPlay made them. The first
//                  may be the discard that ended the turn before, from recordDiscard. Never changed
//                  in place, because the turn in a record shares it.
//   undoRequest    { approvedBy: [playerId] } while the last of them is being asked about, else null

// --- Reading ----------------------------------------------------------

const lastPlay = (state) => {
    return state.turn.undoablePlays.at(-1) ?? null;
};

// The players the open request still waits for; [] when none is open.
const playersToAnswer = (state) => {
    const { undoRequest } = state.turn;
    if (undoRequest === null) {
        return [];
    }
    const { playerId: askerId } = lastPlay(state);
    return state.players.filter(playerId => playerId !== askerId && !undoRequest.approvedBy.includes(playerId));
};

// Where the card was put: { buildPile } for a play, { discardPile } for a discard.
const placeOf = ({ buildPile, discardPile }) => {
    return discardPile === undefined ? { buildPile } : { discardPile };
};

// The open request as everyone sees it, or null. The card was played face up, so naming it gives
// nothing away, even when it has been shuffled into the deck since.
const viewUndoRequest = (state) => {
    const { undoRequest } = state.turn;
    if (undoRequest === null) {
        return null;
    }

    const play = lastPlay(state);
    const { playerId, cardId } = play;
    const { key } = state.cards.get(cardId);
    return {
        playerId,
        card: { id: cardId, key },
        ...placeOf(play),
        approvedBy: [...undoRequest.approvedBy],
        waitingFor: playersToAnswer(state),
    };
};

// --- Changing ---------------------------------------------------------

// How the match stands before a card is put down, for undoLastPlay.
//   cardsAfter  the cards after it in its hand, so that it can go back to its own place there
//   turn        the turn as it is, but for a request, which playing on drops
const recordMove = (state, cardId) => {
    const fromZoneId = state.zones.whereIs(cardId);
    const fromCardIds = state.zones.cardsIn(fromZoneId);
    return {
        playerId: state.turn.playerId,
        cardId,
        fromZoneId,
        cardsAfter: fromCardIds.slice(fromCardIds.indexOf(cardId) + 1),
        turn: { ...state.turn, undoRequest: null },
        turnsWithoutProgress: state.turnsWithoutProgress,
    };
};

// Call it before the card moves.
//   pileCards  the build pile's cards, bottom first, and what each counts as
const recordPlay = (state, cardId, buildPile) => {
    const pileCards = [];
    for (const pileCardId of state.zones.cardsIn(buildPileZoneId(buildPile))) {
        const { playedAs } = state.cards.get(pileCardId).state;
        pileCards.push({ cardId: pileCardId, playedAs });
    }
    return { ...recordMove(state, cardId), buildPile, pileCards };
};

// Call it before the card moves.
const recordDiscard = (state, cardId, discardPile) => {
    return { ...recordMove(state, cardId), discardPile };
};

// Puts the build pile back as it was before the play, but with the played card still on it. The deck
// keeps its order, without the cards that come out of it again.
const restoreBuildPile = (state, play, events) => {
    const pileZoneId = buildPileZoneId(play.buildPile);

    // The pile is in the deck when the play completed or emptied it.
    for (const { cardId, playedAs } of play.pileCards) {
        if (state.zones.whereIs(cardId) !== 'deck') {
            continue;
        }
        const pileCard = state.cards.get(cardId);
        if (pileCard.hasTag('special')) {
            pileCard.state.playedAs = playedAs;
        }
        state.zones.move(cardId, pileZoneId, events);
    }

    const card = state.cards.get(play.cardId);
    if (card.hasTag('special')) {
        card.state.playedAs = null;
    }
    // The card may be in the deck too, and nobody but its owner would see it go from there to the hand.
    state.zones.move(play.cardId, pileZoneId, new EventLog());
};

// Puts what the player on turn drew back on the deck, the last card first. Those cards are the end of
// their hand, because anything they have played since has gone back before.
const returnDraw = (state, events) => {
    const { playerId, cardsDrawn } = state.turn;
    const hand = state.zones.cardsIn(handZoneId(playerId));
    const drawn = hand.slice(hand.length - cardsDrawn);
    for (const cardId of drawn.reverse()) {
        state.zones.move(cardId, 'deck', events);
    }
};

// Puts everything back as it was before the last play or discard.
const undoLastPlay = (state, events) => {
    const play = lastPlay(state);
    const { playerId, cardId, fromZoneId, cardsAfter, discardPile } = play;
    if (discardPile === undefined) {
        restoreBuildPile(state, play, events);
    } else {
        returnDraw(state, events);
    }

    state.zones.move(cardId, fromZoneId, events);
    const unreported = new EventLog();
    for (const cardIdAfter of cardsAfter) {
        state.zones.move(cardIdAfter, fromZoneId, unreported);
    }

    state.turn = play.turn;
    state.turnsWithoutProgress = play.turnsWithoutProgress;
    events.emit('playUndone', { playerId, cardId, ...placeOf(play) });
};

// Nothing played or discarded so far can go back any more.
const forgetPlays = (state) => {
    state.turn.undoablePlays = [];
};

// The player on turn has carried on without waiting for the answers.
const dropUndoRequest = (state, events) => {
    if (state.turn.undoRequest === null) {
        return;
    }
    state.turn.undoRequest = null;
    events.emit('undoDropped', { playerId: state.turn.playerId });
};

export {
    lastPlay,
    placeOf,
    playersToAnswer,
    viewUndoRequest,
    recordPlay,
    recordDiscard,
    undoLastPlay,
    forgetPlays,
    dropUndoRequest,
};
