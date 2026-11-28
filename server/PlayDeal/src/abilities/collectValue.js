const { RequestKind } = require('../state/Request');
const { openRequest } = require('../rules/requests');
const { targetsFitAbility, pickTargets } = require('./targets');

// Debt Collector and Birthday: each target owes the author a fixed amount.
// Extra command fields: targetPlayerId, when the card targets one player.
module.exports = {
    name: 'collectValue',

    guards: [
        targetsFitAbility,
    ],

    apply(state, command, card, events) {
        const { amount, target } = card.definition.ability;
        for (const targetId of pickTargets(state, command, target)) {
            openRequest(state, {
                kind: RequestKind.PAY_VALUE,
                authorId: command.playerId,
                targetId,
                sourceCardId: card.id,
                payload: { amount },
                contestable: card.hasTag('contestable'),
            }, events);
        }
    },
};
