import { defineGame, defineActions, definePhases, makeMove, error, CoreErrors } from '../../src/index.js';

// A tiny dice race used to test the runtime: on your turn you roll (1-6, from the seeded RNG)
// and add it to your total; the first to reach the target wins. A turn is roll -> done, and
// entering done passes the turn on.

const isTurnOwner = (state, command) => {
    if (state.turn.playerId !== command.playerId) {
        return error(CoreErrors.NOT_YOUR_TURN, 'It is not your turn');
    }
    return null;
};

const startTurn = (state, playerId, events) => {
    state.turn = { playerId, hasRolled: false };
    events.emit('turnStarted', { playerId });
};

const passTurnOn = (state, events) => {
    const index = state.players.indexOf(state.turn.playerId);
    startTurn(state, state.players[(index + 1) % state.players.length], events);
};

const phases = definePhases({
    phaseOf: (state) => {
        if (state.winnerId !== null) {
            return null;
        }
        return state.turn.hasRolled ? 'done' : 'roll';
    },
    turnOf: (state) => state.turn.playerId,
    phases: [
        { name: 'roll', allowedActions: ['roll'] },
        { name: 'done', allowedActions: [], onEnter: passTurnOn },
    ],
});

const rollAction = {
    type: 'roll',
    guards: [isTurnOwner, phases.guard],
    apply(state, command, events) {
        const rolled = state.rng.randIntBetween(1, 6);
        state.totals[command.playerId] += rolled;
        state.turn.hasRolled = true;
        events.emit('rolled', { playerId: command.playerId, rolled });

        if (state.totals[command.playerId] >= state.target) {
            state.winnerId = command.playerId;
        }
    },
};

// Allowed in no phase: phases.guard always refuses it.
const cheatAction = {
    type: 'cheat',
    guards: [phases.guard],
    apply() {},
};

const setup = ({ players, options, rng }) => {
    const totals = {};
    for (const playerId of players) {
        totals[playerId] = 0;
    }
    return { rng, players, totals, target: options.target, winnerId: null, turn: { playerId: players[0], hasRolled: false } };
};

const raceGame = defineGame({
    id: 'race',
    name: 'Race',
    version: 1,
    minPlayers: 2,
    maxPlayers: 4,
    defaultOptions: { target: 20 },
    validateOptions: (options) => {
        if (!Number.isInteger(options.target) || options.target < 1) {
            return 'target must be a whole number of at least 1';
        }
        return null;
    },
    setup,
    actions: defineActions([rollAction, cheatAction]),
    phases,
    view: (state, playerId) => {
        return { viewerId: playerId, totals: { ...state.totals }, turn: { ...state.turn } };
    },
    // Only a roll, on your own turn. legalActions is left to its default (the moves' types).
    legalMoves: (state, playerId) => {
        if (state.winnerId !== null || state.turn.playerId !== playerId) {
            return [];
        }
        return [makeMove({ command: { type: 'roll', playerId }, label: 'Roll' })];
    },
    outcome: (state) => {
        if (state.winnerId === null) {
            return null;
        }
        return { winners: [state.winnerId], scores: { ...state.totals } };
    },
});

export { raceGame };
