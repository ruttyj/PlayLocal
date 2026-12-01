import { Errors } from '../protocol/errors.js';
import { error } from '@play/core';

// Who an action card is aimed at. A card's ability names its target:
//   'one'  the opponent named by the command's targetPlayerId
//   'all'  every other player (the command leaves targetPlayerId out)

const isLeftOut = (value) => {
    return value === undefined || value === null;
};

// Guard for abilities with a target. Reads the played card's ability, so list it after
// playAction's own card guards.
const targetsFitAbility = (state, command) => {
    const target = state.cards.get(command.cardId).definition.ability.target;
    const targetPlayerId = command.targetPlayerId;

    if (target === 'all') {
        if (!isLeftOut(targetPlayerId)) {
            return error(Errors.BAD_COMMAND, 'This card is aimed at every other player: leave out targetPlayerId');
        }
        return null;
    }

    if (!state.players.has(targetPlayerId)) {
        return error(Errors.BAD_TARGET, `There is no player ${targetPlayerId}`);
    }
    if (targetPlayerId === command.playerId) {
        return error(Errors.BAD_TARGET, 'You can\'t aim a card at yourself');
    }
    return null;
};

// Every player but this one, in turn order.
const opponentIds = (state, playerId) => {
    return state.players.ids().filter(otherId => otherId !== playerId);
};

// The ids of the players the card is aimed at, in turn order.
const pickTargets = (state, command, target) => {
    if (target === 'all') {
        return opponentIds(state, command.playerId);
    }
    return [command.targetPlayerId];
};

// --- Legal moves ------------------------------------------------------

// Where a card aimed at players can be aimed (for an ability's moveOptions): at everyone at
// once, which is played on the centre area, or at each opponent in turn.
// Returns [{ fields, targets }] as moveOptions does.
const aimOptions = (state, playerId, target) => {
    if (target === 'all') {
        return [{ fields: {}, targets: [{ area: 'play' }] }];
    }

    const options = [];
    for (const opponentId of opponentIds(state, playerId)) {
        options.push({ fields: { targetPlayerId: opponentId }, targets: [{ playerId: opponentId }] });
    }
    return options;
};

export {
    targetsFitAbility,
    opponentIds,
    pickTargets,
    aimOptions,
};
