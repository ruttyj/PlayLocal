const { Command } = require('../protocol/commands');
const { Event } = require('../protocol/events');
const { isInLobby } = require('../rules/guards');

// command: { type: 'joinGame' }
// The new player's id is given out here (join order) and reported in the playerJoined event,
// so any playerId on the command is ignored.
module.exports = {
    type: Command.JOIN_GAME,

    guards: [
        isInLobby,
    ],

    apply(state, command, events) {
        const playerId = state.players.add();
        state.zones.addZone(`hand:${playerId}`);
        state.zones.addZone(`bank:${playerId}`);
        events.emit(Event.PLAYER_JOINED, { playerId });
    },
};
