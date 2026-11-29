// Error codes a refused command can carry (B1) that any card game can use. Each game spreads
// these into its own error list. Shared with the client, which switches on the code.
// Each value equals its key so codes read the same in logs, tests and on the wire.
// Only things a player can do wrong get a code; programming errors throw instead.
const CoreErrors = {
    UNKNOWN_ACTION: 'UNKNOWN_ACTION',
    BAD_COMMAND: 'BAD_COMMAND',
    NOT_YOUR_TURN: 'NOT_YOUR_TURN',
    WRONG_PHASE: 'WRONG_PHASE',
    NO_ACTIONS_LEFT: 'NO_ACTIONS_LEFT',
    CARD_NOT_THERE: 'CARD_NOT_THERE',
    CARD_CANT_DO_THAT: 'CARD_CANT_DO_THAT',
    NOT_YOUR_RESPONSE: 'NOT_YOUR_RESPONSE',
    GAME_NOT_STARTED: 'GAME_NOT_STARTED',
    GAME_ALREADY_STARTED: 'GAME_ALREADY_STARTED',
    NOT_ENOUGH_PLAYERS: 'NOT_ENOUGH_PLAYERS',
    GAME_OVER: 'GAME_OVER',
    BAD_TARGET: 'BAD_TARGET',
    REQUEST_NOT_OPEN: 'REQUEST_NOT_OPEN', // answering a request that is no longer open
    NOT_CONTESTABLE: 'NOT_CONTESTABLE',   // contesting a request that can't be contested
};

export { CoreErrors };
