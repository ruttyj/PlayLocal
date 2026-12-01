import { RequestKind } from '../state/Request.js';
import { openRequest } from '../rules/requests.js';
import { targetsFitAbility, pickTargets, aimOptions } from './targets.js';

// Debt Call and Block Party: each target owes the author a fixed amount.
// Extra command fields: targetPlayerId, when the card targets one player.
export default {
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

    moveOptions(state, playerId, card) {
        return aimOptions(state, playerId, card.definition.ability.target);
    },
};
