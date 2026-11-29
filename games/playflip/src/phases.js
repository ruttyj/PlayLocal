import { definePhases } from '@play/core';
import { isActive, isRoundOver, passTurn, finishRound } from './round.js';
import { openChoice } from './choices.js';
import { runTasks } from './resolver.js';

// PlayFlip's phases, worked out from the state. Only turn and choosing wait for a player; the
// other three are transient and move the game on in their onEnter:
//
//   turn       the turn player hits or stays
//   choosing   a choice (choices.js) is waiting on its chooser, who is the position's player
//   resolving  card work is on the task stack: runTasks works through it
//   nextTurn   the turn player has hit or stayed, or is out: pass to the next active player
//   roundOver  score the round, then deal the next one or end the match
//
// The checks run in this order because a Lucky Seven ends the round at once, even with card
// work left on the stack, and a choice holds that work until it is answered.

const Phase = Object.freeze({
    TURN: 'turn',
    CHOOSING: 'choosing',
    RESOLVING: 'resolving',
    NEXT_TURN: 'nextTurn',
    ROUND_OVER: 'roundOver',
});

const turnIsDone = (state) => {
    return state.round.turnTaken || !isActive(state, state.round.turnPlayerId);
};

// null once the match is over.
const phaseOf = (state) => {
    if (state.winners !== null) {
        return null;
    }
    if (isRoundOver(state)) {
        return Phase.ROUND_OVER;
    }
    if (state.requests.hasUnresolved()) {
        return Phase.CHOOSING;
    }
    if (state.round.tasks.length > 0) {
        return Phase.RESOLVING;
    }
    if (turnIsDone(state)) {
        return Phase.NEXT_TURN;
    }
    return Phase.TURN;
};

// While someone is choosing, the position names them, so phaseChanged tells every client who
// the match is waiting on.
const turnOf = (state) => {
    const choice = openChoice(state);
    if (choice !== null) {
        return choice.targetId;
    }
    return state.round.turnPlayerId;
};

const phases = definePhases({
    phaseOf,
    turnOf,
    phases: [
        { name: Phase.TURN, allowedActions: ['hit', 'stay'] },
        { name: Phase.CHOOSING, allowedActions: ['chooseTarget'] },
        { name: Phase.RESOLVING, allowedActions: [], onEnter: runTasks },
        { name: Phase.NEXT_TURN, allowedActions: [], onEnter: passTurn },
        { name: Phase.ROUND_OVER, allowedActions: [], onEnter: finishRound },
    ],
});

export { Phase, phases };
