// Command types a client can dispatch (A1, B1). Shared with the client.
const Command = {
    JOIN_GAME: 'joinGame',
    START_GAME: 'startGame',
    DRAW_CARDS: 'drawCards',
    BANK_CARD: 'bankCard',
    PLAY_PROPERTY: 'playProperty',
    MOVE_PROPERTY: 'moveProperty',
    FLIP_WILD: 'flipWild',
    PLAY_ACTION: 'playAction',
    ADD_BUILDING: 'addBuilding',
    SAY_NO: 'sayNo',
    GIVE_IN: 'giveIn',
    PAY: 'pay',
    PLACE_PROPERTY: 'placeProperty',
    DISCARD: 'discard',
    END_TURN: 'endTurn',
};

module.exports = { Command };
