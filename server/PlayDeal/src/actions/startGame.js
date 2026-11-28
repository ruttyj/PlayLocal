const { Command } = require('../protocol/commands');
const { Errors } = require('../protocol/errors');
const { Event } = require('../protocol/events');
const { Stage } = require('../protocol/stages');
const { error } = require('../rules/result');
const { isInLobby } = require('../rules/guards');
const { shuffleDeckUnlessFixed, dealStartingHands, startTurn } = require('../rules/turns');

const hasEnoughPlayers = (state) => {
    const needed = state.settings.minPlayers;
    if (state.players.count() < needed) {
        return error(Errors.NOT_ENOUGH_PLAYERS, `The game needs at least ${needed} players`);
    }
    return null;
};

// command: { type: 'startGame' }
// Shuffles (unless the deck was built for a test), deals the opening hands when
// setup.dealOnStart, and starts the first player's turn in the draw phase.
module.exports = {
    type: Command.START_GAME,

    guards: [
        isInLobby,
        hasEnoughPlayers,
    ],

    apply(state, command, events) {
        state.status.stage = Stage.PLAYING;
        events.emit(Event.GAME_STARTED, { playerIds: state.players.ids() });

        shuffleDeckUnlessFixed(state);
        if (state.setup.dealOnStart) {
            dealStartingHands(state, events);
        }

        const firstPlayerId = state.players.ids()[0];
        startTurn(state, firstPlayerId, events);
    },
};
