import { CoreEvent } from '@play/core';

// Event types a command can emit (E1): the core events (cardMoved, and phaseChanged from the
// phase machine) plus PlayDeal's own. Shared with the client, which animates them.
// Small events (cardMoved) keep the client's copy of the state right; meaningful ones
// (requestOpened, gameWon) drive messages to the player.
const Event = {
    ...CoreEvent,
    PLAYER_JOINED: 'playerJoined',
    GAME_STARTED: 'gameStarted',
    TURN_STARTED: 'turnStarted',
    ACTION_USED: 'actionUsed',
    REQUEST_OPENED: 'requestOpened',
    REQUEST_CHANGED: 'requestChanged',
    GAME_WON: 'gameWon',
    WILD_FLIPPED: 'wildFlipped',
};

export { Event };
