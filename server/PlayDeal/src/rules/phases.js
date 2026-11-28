const { Event } = require('../protocol/events');

// The phases of a turn (D1). The phase is worked out from facts about the turn instead of
// being stored, so it can't get stuck or drift out of step with the cards:
//   draw -> action <-> responses -> discard (only if over the hand limit) -> done
// dispatch starts the next player's turn as soon as the phase reaches done.
const Phase = {
    DRAW: 'draw',
    ACTION: 'action',
    RESPONSES: 'responses',
    DISCARD: 'discard',
    DONE: 'done',
};

// How many cards the player must discard before their turn can end; 0 when under the limit.
const cardsOverHandLimit = (state, playerId) => {
    const handSize = state.zones.count(`hand:${playerId}`);
    return Math.max(0, handSize - state.settings.maxHandSize);
};

// The phase of the current turn, or null before the game starts (there is no turn yet).
// state.turn: { playerId, hasDrawn, actionsUsed, wantsToEnd }
const currentPhase = (state) => {
    const turn = state.turn;
    if (!turn) {
        return null;
    }

    if (!turn.hasDrawn) {
        return Phase.DRAW;
    }
    if (state.requests.hasUnresolved()) {
        return Phase.RESPONSES;
    }
    if (!turn.wantsToEnd) {
        return Phase.ACTION;
    }
    if (cardsOverHandLimit(state, turn.playerId) > 0) {
        return Phase.DISCARD;
    }
    return Phase.DONE;
};

// --- Phase change events ----------------------------------------------

// Whose turn it is and which phase it's in. dispatch takes one before a command and compares
// it with the position after, so clients hear about every phase change in one place instead
// of each action having to remember to emit it.
const turnPosition = (state) => {
    if (!state.turn) {
        return { playerId: null, phase: null };
    }
    return { playerId: state.turn.playerId, phase: currentPhase(state) };
};

// Emits phaseChanged { playerId, phase } when the command moved the game to another phase or
// another player's turn. Only the final position is reported: a turn that ends passes through
// done on its way to the next player's draw, and only the draw is emitted.
const emitPhaseChangeIfAny = (before, state, events) => {
    const after = turnPosition(state);
    const isSamePosition = before.playerId === after.playerId && before.phase === after.phase;
    if (isSamePosition) {
        return;
    }
    events.emit(Event.PHASE_CHANGED, after);
};

module.exports = {
    Phase,
    currentPhase,
    cardsOverHandLimit,
    turnPosition,
    emitPhaseChangeIfAny,
};
