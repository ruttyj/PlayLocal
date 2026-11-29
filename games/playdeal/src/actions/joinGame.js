import { Command } from '../protocol/commands.js';
import { Event } from '../protocol/events.js';
import { isInLobby } from '../rules/guards.js';
import { seatPlayer } from '../rules/turns.js';

// command: { type: 'joinGame' }
// Lobby only (PlayDealGame's test harness): a hosted match is set up with its players instead.
// The new player's id is given out here (join order) and reported in the playerJoined event,
// so any playerId on the command is ignored.
export default {
    type: Command.JOIN_GAME,

    guards: [
        isInLobby,
    ],

    apply(state, command, events) {
        const playerId = seatPlayer(state);
        events.emit(Event.PLAYER_JOINED, { playerId });
    },
};
