import drawCardsAbility from './drawCards.js';
import collectValueAbility from './collectValue.js';
import chargeRentAbility from './chargeRent.js';
import stealPropertyAbility from './stealProperty.js';
import swapPropertyAbility from './swapProperty.js';
import stealCollectionAbility from './stealCollection.js';

// Every action-card effect, one module per ability (C2). A card's definition names its ability
// ({ ability: { name, ...settings } }) and playAction looks the module up here. A module is:
//   name            the ability name card definitions use
//   guards          checks run after playAction's own, before anything changes (B2)
//   apply           (state, command, card, events) does the effect. playAction has already
//                   moved the card (and any augments) to the active pile and used the actions.
//   augmentTag      optional: the tag of cards that may be played with it in augmentCardIds
//   agreedEffects   optional: { [requestKind]: (state, request, events) }, run when the target
//                   gives in to a request of that kind (not payments: pay settles those)
//   moveOptions     (state, playerId, card) -> [{ fields, targets }]: every way the card can be
//                   played now, as the ability's extra command fields and the spots the player
//                   taps for them, in order (rules/legalMoves.js builds the moves from these)
const ABILITIES = [
    drawCardsAbility,
    collectValueAbility,
    chargeRentAbility,
    stealPropertyAbility,
    swapPropertyAbility,
    stealCollectionAbility,
];

const abilitiesByName = new Map();
const agreedEffectsByKind = new Map();
for (const ability of ABILITIES) {
    abilitiesByName.set(ability.name, ability);
    for (const [kind, effect] of Object.entries(ability.agreedEffects || {})) {
        agreedEffectsByKind.set(kind, effect);
    }
}

// The ability module a card is played with, or null when it has none (or it isn't built yet).
const abilityFor = (card) => {
    const ability = card.definition.ability;
    if (!ability) {
        return null;
    }
    return abilitiesByName.get(ability.name) || null;
};

// What agreeing to a non-payment request does. Only kinds opened by a registered ability can
// exist, so a missing effect is a programming error.
const agreedEffectFor = (kind) => {
    const effect = agreedEffectsByKind.get(kind);
    if (!effect) {
        throw new Error(`No ability says what agreeing to a "${kind}" request does`);
    }
    return effect;
};

export {
    abilityFor,
    agreedEffectFor,
};
