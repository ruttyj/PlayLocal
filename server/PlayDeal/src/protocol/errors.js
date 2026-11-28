// Error codes a refused command can carry (B1). Shared with the client, which switches on the code.
// Each value equals its key so codes read the same in logs, tests and on the wire.
// Only things a player can do wrong get a code; programming errors throw instead.
const Errors = {
    UNKNOWN_ACTION: 'UNKNOWN_ACTION',
    BAD_COMMAND: 'BAD_COMMAND',
    NOT_YOUR_TURN: 'NOT_YOUR_TURN',
    WRONG_PHASE: 'WRONG_PHASE',
    NO_ACTIONS_LEFT: 'NO_ACTIONS_LEFT',
    CARD_NOT_THERE: 'CARD_NOT_THERE',
    CARD_CANT_DO_THAT: 'CARD_CANT_DO_THAT',
    NOT_YOUR_RESPONSE: 'NOT_YOUR_RESPONSE',
    UNDERPAID: 'UNDERPAID',
    OVERPAID: 'OVERPAID',
    GAME_NOT_STARTED: 'GAME_NOT_STARTED',
    GAME_ALREADY_STARTED: 'GAME_ALREADY_STARTED',
    NOT_ENOUGH_PLAYERS: 'NOT_ENOUGH_PLAYERS',
    GAME_OVER: 'GAME_OVER',
    BAD_TARGET: 'BAD_TARGET',
    COLLECTION_NOT_YOURS: 'COLLECTION_NOT_YOURS',
    CARD_DOESNT_FIT: 'CARD_DOESNT_FIT',
    REQUEST_NOT_OPEN: 'REQUEST_NOT_OPEN',
    NOT_CONTESTABLE: 'NOT_CONTESTABLE',
};

module.exports = { Errors };
