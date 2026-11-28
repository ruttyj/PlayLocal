// Event types a command can emit (E1). Shared with the client, which animates them.
// Small events (cardMoved) keep the client's copy of the state right; meaningful ones
// (requestOpened, gameWon) drive messages to the player.
const Event = {
    CARD_MOVED: 'cardMoved',
    PLAYER_JOINED: 'playerJoined',
    GAME_STARTED: 'gameStarted',
    TURN_STARTED: 'turnStarted',
    PHASE_CHANGED: 'phaseChanged',
    ACTION_USED: 'actionUsed',
    REQUEST_OPENED: 'requestOpened',
    REQUEST_CHANGED: 'requestChanged',
    GAME_WON: 'gameWon',
    WILD_FLIPPED: 'wildFlipped',
};

module.exports = { Event };
