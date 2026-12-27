import { definePhases } from '@play/core';
import { fillHand } from './deck.js';
import { isGameOver } from './rules.js';
import { dropUndoRequest } from './undo.js';

// A turn is draw -> play -> done. draw and done are transient: entering draw fills the hand
// up, entering done passes the turn on. The player only acts in play, which ends when they
// discard (or, with an empty hand and nothing left to draw, end their turn).
//
// The match is blocked, and ends, when a whole round of turns passes in which nobody draws a
// card or plays one onto a build pile. Nobody drawing means the deck is empty (every turn
// starts with a hand that isn't full, since the last one ended with a discard or an empty
// hand), and with no new cards and no building, the cards a player could build with only get
// fewer. Without this rule such a match would go round forever. See outcome.js for who wins.

// --- Turn state -------------------------------------------------------

// turn: { playerId, hasDrawn, isOver, madeProgress, undoablePlays, undoRequest }
//   hasDrawn       the hand has been filled for this turn (the draw phase is over)
//   isOver         the player has discarded or ended the turn (the done phase)
//   madeProgress   a card was drawn or played onto a build pile this turn
//   undoablePlays  the plays that can still be taken back, and the open request to take back the
//   undoRequest    last of them, or null: see undo.js
const startTurn = (state, playerId, events) => {
    state.turn = {
        playerId,
        hasDrawn: false,
        isOver: false,
        madeProgress: false,
        undoablePlays: [],
        undoRequest: null,
    };
    events.emit('turnStarted', { playerId });
};

const nextPlayerId = (state) => {
    const index = state.players.indexOf(state.turn.playerId);
    return state.players[(index + 1) % state.players.length];
};

// --- Phase hooks ------------------------------------------------------

const drawForTurn = (state, events) => {
    const drawn = fillHand(state, state.turn.playerId, events);
    if (drawn > 0) {
        state.turn.madeProgress = true;
    }
    state.turn.hasDrawn = true;
};

const countIdleTurns = (state) => {
    if (state.turn.madeProgress) {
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
    startTurn(state, nextPlayerId(state), events);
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
    return 'play';
};

const phases = definePhases({
    phaseOf,
    turnOf: (state) => state.turn.playerId,
    phases: [
        { name: 'draw', allowedActions: [], onEnter: drawForTurn },
        { name: 'play', allowedActions: ['playCard', 'discard', 'endTurn', 'askUndo', 'answerUndo'] },
        { name: 'done', allowedActions: [], onEnter: finishTurn },
    ],
});

export { phases, startTurn };
