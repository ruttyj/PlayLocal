import { drawFromDeck } from '../rules/turns.js';

// Draw Cards (DRAW_CARDS): the player draws the ability's amount (2) more cards from the deck.
// No extra command fields.
export default {
    name: 'drawCards',

    guards: [],

    apply(state, command, card, events) {
        drawFromDeck(state, command.playerId, card.definition.ability.amount, events);
    },

    // Played on the centre area, aimed at nobody.
    moveOptions() {
        return [{ fields: {}, targets: [{ area: 'play' }] }];
    },
};
