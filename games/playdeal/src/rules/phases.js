import { definePhases } from '@play/core';
import { Command } from '../protocol/commands.js';
import { startNextTurn } from './turns.js';

// The phases of a turn (D1). The phase is worked out from facts about the turn instead of
// being stored, so it can't get stuck or drift out of step with the cards:
//   draw -> action <-> responses -> discard (only if over the hand limit) -> done
// turnPhases (below) declares them for @play/core's phase machine. Entering done starts the
// next player's turn in the same dispatch.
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

const turnOwner = (state) => {
    if (!state.turn) {
        return null;
    }
    return state.turn.playerId;
};

// --- Phase machine ----------------------------------------------------

// allowedActions is the one statement of which commands each phase takes: the turn actions list
// turnPhases.guard after isTurnOwner (so a player out of turn hears "not your turn" first), and
// legalActions offers the same list.
// The response commands check the request instead of the phase: requests are only open in
// the responses phase.
// After every command the machine reports one phaseChanged { playerId, phase } when the
// command moved the game to another phase or another player's turn. A turn that ends passes
// through done on its way to the next player's draw, and only the draw is reported.
const turnPhases = definePhases({
    phaseOf: currentPhase,
    turnOf: turnOwner,
    phases: [
        {
            name: Phase.DRAW,
            allowedActions: [Command.DRAW_CARDS],
        },
        {
            name: Phase.ACTION,
            allowedActions: [
                Command.BANK_CARD,
                Command.PLAY_PROPERTY,
                Command.MOVE_PROPERTY,
                Command.FLIP_WILD,
                Command.PLAY_ACTION,
                Command.ADD_BUILDING,
                Command.END_TURN,
            ],
        },
        {
            name: Phase.RESPONSES,
            allowedActions: [Command.SAY_NO, Command.GIVE_IN, Command.PAY, Command.PLACE_PROPERTY],
        },
        {
            name: Phase.DISCARD,
            allowedActions: [Command.DISCARD],
        },
        {
            name: Phase.DONE,
            allowedActions: [],
            onEnter: startNextTurn,
        },
    ],
});

export {
    Phase,
    currentPhase,
    cardsOverHandLimit,
    turnPhases,
};
