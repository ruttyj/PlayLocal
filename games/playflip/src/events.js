// The events PlayFlip emits besides core's cardMoved and phaseChanged. Each value equals its
// key's camelCase form so events read the same in logs, tests and on the wire.
const PlayFlipEvent = Object.freeze({
    ROUND_STARTED: 'roundStarted',             // { round, dealerId }
    PLAYER_STAYED: 'playerStayed',             // { playerId }
    PLAYER_BUSTED: 'playerBusted',             // { playerId, cardId }: cardId is the duplicate
    LIFELINE_USED: 'lifelineUsed',             // { playerId, cardId, lifelineCardId }
    LIFELINE_GIVEN: 'lifelineGiven',           // { fromPlayerId, toPlayerId, cardId }
    LIFELINE_DISCARDED: 'lifelineDiscarded',   // { playerId, cardId }: nobody could take it
    PLAYER_LOCKED_IN: 'playerLockedIn',        // { playerId, byPlayerId, cardId }
    TRIPLE_DRAW_STARTED: 'tripleDrawStarted',  // { playerId, byPlayerId, cardId }
    CHOICE_OPENED: 'choiceOpened',             // { requestId, kind, chooserId, cardId, options }
    LUCKY_SEVEN: 'luckySeven',                 // { playerId }: seven different numbers
    DISCARD_RESHUFFLED: 'discardReshuffled',   // { count }
    DECK_EXHAUSTED: 'deckExhausted',           // {}: no card left to draw anywhere
    ROUND_SCORED: 'roundScored',               // { round, scores, totals, statuses, luckySevenBy }
    MATCH_OVER: 'matchOver',                   // { winners, totals }
});

export { PlayFlipEvent };
