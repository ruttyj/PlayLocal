import { Command } from '../protocol/commands.js';
import { Errors } from '../protocol/errors.js';
import { error } from '@play/core';
import { isInLobby } from '../rules/guards.js';
import { startPlaying } from '../rules/turns.js';

const hasEnoughPlayers = (state) => {
    const needed = state.settings.minPlayers;
    if (state.players.count() < needed) {
        return error(Errors.NOT_ENOUGH_PLAYERS, `The game needs at least ${needed} players`);
    }
    return null;
};

// command: { type: 'startGame' }
// Lobby only (PlayDealGame's test harness): a hosted match starts in setup instead.
// Shuffles (unless the deck was built for a test), deals the opening hands when
// setup.dealOnStart, and starts the first player's turn in the draw phase.
export default {
    type: Command.START_GAME,

    guards: [
        isInLobby,
        hasEnoughPlayers,
    ],

    apply(state, command, events) {
        startPlaying(state, events);
    },
};
