import { definePhases } from '@play/core';
import { fillHand } from './deck.js';
import { handZoneId } from './table.js';
import { isGameOver } from './rules.js';
import { dropUndoRequest } from './undo.js';

// A turn is draw -> play -> done, with a visit to swap while choosing replacements.
// Entering draw fills the hand. Entering done passes the turn on after the player discards
// or ends their turn with an empty hand and nothing left to draw.
//
// The match is blocked, and ends, when a whole round of turns passes in which nobody draws a
// card, builds or plays from their stock pile. Nobody drawing means the deck is empty (every turn
// starts with a hand that isn't full, since the last one ended with a discard or an empty
// hand), and with no new cards and no building, the cards a player could build with only get
// fewer. Without this rule such a match would go round forever. See outcome.js for who wins.
//
// Swaps don't count as cards here, in the deck or drawn. Each one played goes back into the deck, so
// the last few could otherwise be drawn and played in turn forever.

// --- Turn state -------------------------------------------------------

// turn: { playerId, hasDrawn, cardsDrawn, isOver, madeProgress, swapCardId, undoablePlays, undoRequest }
//   hasDrawn       the hand has been filled for this turn (the draw phase is over)
//   cardsDrawn     how many cards that took
//   isOver         the player has discarded or ended the turn (the done phase)
//   madeProgress   the player drew a card that isn't a Swap, built, or played from their stock pile
//   swapCardId     the Swap waiting for its player's choice, or null
//   undoablePlays  the plays that can still be taken back (and the discard before them), and the
//   undoRequest    open request to take back the last of them, or null: see undo.js
const startTurn = (state, playerId, events, undoablePlays = []) => {
    state.turn = {
        playerId,
        hasDrawn: false,
        cardsDrawn: 0,
        isOver: false,
        madeProgress: false,
        swapCardId: null,
        undoablePlays,
        undoRequest: null,
    };
    events.emit('turnStarted', { playerId });
};

const nextPlayerId = (state) => {
    const index = state.players.indexOf(state.turn.playerId);
    return state.players[(index + 1) % state.players.length];
};

// --- Phase hooks ------------------------------------------------------

const includesBuildCard = (state, cardIds) => {
    return cardIds.some(cardId => !state.cards.get(cardId).hasTag('action'));
};

const drawForTurn = (state, events) => {
    const { playerId } = state.turn;
    const drawn = fillHand(state, playerId, events);
    const hand = state.zones.cardsIn(handZoneId(playerId));
    const drawnCardIds = hand.slice(hand.length - drawn);
    if (includesBuildCard(state, drawnCardIds)) {
        state.turn.madeProgress = true;
    }
    state.turn.hasDrawn = true;
    state.turn.cardsDrawn = drawn;
};

const countIdleTurns = (state) => {
    // The deck can hold more than Swaps although only Swaps were drawn.
    const canDrawMore = includesBuildCard(state, state.zones.cardsIn('deck'));
    if (state.turn.madeProgress || canDrawMore) {
        state.turnsWithoutProgress = 0;
    } else {
        state.turnsWithoutProgress += 1;
    }
};

const finishTurn = (state, events) => {
    dropUndoRequest(state, events);
    countIdleTurns(state);

    const isBlocked = state.turnsWithoutProgress >= state.players.length;
    if (isBlocked) {
        state.isBlocked = true;
        events.emit('gameBlocked', {});
        return;
    }
    startTurn(state, nextPlayerId(state), events, state.turn.undoablePlays);
};

// --- Phases -----------------------------------------------------------

const phaseOf = (state) => {
    if (isGameOver(state)) {
        return null;
    }
    if (!state.turn.hasDrawn) {
        return 'draw';
    }
    if (state.turn.isOver) {
        return 'done';
    }
    if (state.turn.swapCardId !== null) {
        return 'swap';
    }
    return 'play';
};

const phases = definePhases({
    phaseOf,
    turnOf: (state) => state.turn.playerId,
    phases: [
        { name: 'draw', allowedActions: [], onEnter: drawForTurn },
        { name: 'play', allowedActions: ['playCard', 'playSwap', 'discard', 'endTurn', 'askUndo', 'answerUndo'] },
        { name: 'swap', allowedActions: ['finishSwap'] },
        { name: 'done', allowedActions: [], onEnter: finishTurn },
    ],
});

export { phases, startTurn };
