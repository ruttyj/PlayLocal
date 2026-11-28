const { drawFromDeck } = require('../rules/turns');

// Draw Cards (DRAW_CARDS): the player draws the ability's amount (2) more cards from the deck.
// No extra command fields.
module.exports = {
    name: 'drawCards',

    guards: [],

    apply(state, command, card, events) {
        drawFromDeck(state, command.playerId, card.definition.ability.amount, events);
    },
};
