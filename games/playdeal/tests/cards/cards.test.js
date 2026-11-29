import { assert } from 'chai';
import { describe, it } from 'mocha';

import { CARD_DEFINITIONS } from '../../src/cards/definitions.js';
import { PROPERTY_SETS, getSetSize } from '../../src/cards/propertySets.js';
import { DECKS } from '../../src/cards/decks.js';

const countCards = (deckList) => {
    let total = 0;
    for (const count of Object.values(deckList)) {
        total += count;
    }
    return total;
};

// Property cards name sets directly; rent cards name them in their ability.
const setsNamedBy = (definition) => {
    if (definition.sets) {
        return definition.sets;
    }
    if (definition.ability && definition.ability.sets) {
        return definition.ability.sets;
    }
    return [];
};

describe('cards: definitions', () => {
    it('gives every card a known type, a number value and a tag list', () => {
        for (const [key, definition] of Object.entries(CARD_DEFINITIONS)) {
            assert.include(['cash', 'property', 'action'], definition.type, key);
            assert.isNumber(definition.value, key);
            assert.isArray(definition.tags, key);
        }
    });

    it('spells the ambiguous tag correctly', () => {
        assert.include(CARD_DEFINITIONS.SUPER_WILD_PROPERTY.tags, 'ambiguous');
        for (const definition of Object.values(CARD_DEFINITIONS)) {
            assert.notInclude(definition.tags, 'ambigious');
        }
    });

    it('lists only known property sets on property cards and rent cards', () => {
        const knownSets = [...Object.keys(PROPERTY_SETS), 'ambiguous'];
        for (const [key, definition] of Object.entries(CARD_DEFINITIONS)) {
            for (const set of setsNamedBy(definition)) {
                assert.include(knownSets, set, key);
            }
        }
    });

    it('gives normal property cards their set tags', () => {
        assert.include(CARD_DEFINITIONS.PROPERTY_BLACK_1.tags, 'transport');
        assert.include(CARD_DEFINITIONS.PROPERTY_PINK_2.tags, 'utility');

        for (const [key, definition] of Object.entries(CARD_DEFINITIONS)) {
            const isNormalProperty = definition.type === 'property'
                && !definition.tags.includes('wildProperty');
            if (!isNormalProperty) {
                continue;
            }

            assert.lengthOf(definition.sets, 1, key);
            for (const tag of PROPERTY_SETS[definition.sets[0]].tags) {
                assert.include(definition.tags, tag, key);
            }
        }
    });

    it('gives cards their own display names', () => {
        assert.equal(CARD_DEFINITIONS.PROPERTY_BLUE_1.name, 'Skyline Penthouse');
        assert.equal(CARD_DEFINITIONS.BLOCK_PARTY.name, 'Block Party');
        assert.equal(CARD_DEFINITIONS.NOPE.name, 'Nope');
    });

    it('names an ability for the request cards', () => {
        assert.deepEqual(CARD_DEFINITIONS.DEBT_CALL.ability, {
            name: 'collectValue',
            amount: 5,
            target: 'one',
        });
        assert.equal(CARD_DEFINITIONS.RENT_BLUE_GREEN.ability.name, 'chargeRent');
        assert.equal(CARD_DEFINITIONS.HOSTILE_TAKEOVER.ability.name, 'stealCollection');
        assert.isUndefined(CARD_DEFINITIONS.NOPE.ability);
    });
});

describe('cards: property sets', () => {
    it('counts set sizes from the normal property cards, matching the old sets', () => {
        const expectedSizes = {
            blue: 2,
            green: 3,
            yellow: 3,
            red: 3,
            orange: 3,
            black: 4,
            purple: 3,
            cyan: 3,
            pink: 2,
            brown: 2,
        };

        assert.sameMembers(Object.keys(PROPERTY_SETS), Object.keys(expectedSizes));
        for (const [code, size] of Object.entries(expectedSizes)) {
            assert.equal(getSetSize(code), size, code);
        }
    });

    it('throws for an unknown set code', () => {
        assert.throws(() => getSetSize('ambiguous'), /not a property set/);
    });
});

describe('cards: decks', () => {
    it('only lists keys that have a definition', () => {
        for (const [deckName, deckList] of Object.entries(DECKS)) {
            for (const key of Object.keys(deckList)) {
                assert.property(CARD_DEFINITIONS, key, `${deckName} lists ${key}`);
            }
        }
    });

    it('has the old scenario sizes', () => {
        const expectedSizes = {
            cash: 20,
            properties: 28,
            wildProperties: 11,
            actions: 47,
            standard: 106,
            default: 48,
            cashOnly: 20,
            propertyOnly: 28,
            propertyCash: 48,
            propertyPlusWild: 39,
            propertyWildCashAction: 106,
        };

        assert.sameMembers(Object.keys(DECKS), Object.keys(expectedSizes));
        for (const [deckName, size] of Object.entries(expectedSizes)) {
            assert.equal(countCards(DECKS[deckName]), size, deckName);
        }
    });

    it('keeps the old card order: default is properties then cash', () => {
        const keys = Object.keys(DECKS.default);
        assert.equal(keys[0], 'PROPERTY_BLUE_1');
        assert.equal(keys[keys.length - 1], 'CASH_1');

        const propertyCashKeys = Object.keys(DECKS.propertyCash);
        assert.equal(propertyCashKeys[0], 'CASH_10');
    });

    it('puts every defined card into the standard deck', () => {
        assert.sameMembers(Object.keys(DECKS.standard), Object.keys(CARD_DEFINITIONS));
    });
});

// The reference deck whose rules PlayDeal follows (106 playable cards). Sets are named by the
// engine's colour codes; black is the transport set and pink the utility set.
describe('cards: the standard deck matches the reference rules', () => {
    it('has the reference rent table for every set', () => {
        const referenceRent = {
            brown: { 1: 1, 2: 2 },
            cyan: { 1: 1, 2: 2, 3: 3 },
            purple: { 1: 1, 2: 2, 3: 4 },
            orange: { 1: 1, 2: 3, 3: 5 },
            red: { 1: 2, 2: 3, 3: 6 },
            yellow: { 1: 2, 2: 4, 3: 6 },
            green: { 1: 2, 2: 4, 3: 7 },
            blue: { 1: 3, 2: 8 },
            black: { 1: 1, 2: 2, 3: 3, 4: 4 },
            pink: { 1: 1, 2: 2 },
        };

        for (const [code, rent] of Object.entries(referenceRent)) {
            assert.deepEqual(PROPERTY_SETS[code].rent, rent, code);
        }
    });

    it('gives each normal property card its set\'s reference bank value', () => {
        const referenceValue = {
            brown: 1,
            cyan: 1,
            purple: 2,
            orange: 2,
            red: 3,
            yellow: 3,
            green: 4,
            blue: 4,
            black: 2,
            pink: 2,
        };

        for (const [key, definition] of Object.entries(CARD_DEFINITIONS)) {
            const isNormalProperty = definition.type === 'property'
                && !definition.tags.includes('wildProperty');
            if (!isNormalProperty) {
                continue;
            }
            assert.equal(definition.value, referenceValue[definition.sets[0]], key);
        }
    });

    it('has the reference count and bank value of every action card', () => {
        // key: [count, value]
        const referenceActions = {
            HOSTILE_TAKEOVER: [2, 5],
            NOPE: [3, 4],
            STEAL_PROPERTY: [3, 3],
            SWAP_PROPERTY: [3, 3],
            DEBT_CALL: [3, 3],
            BLOCK_PARTY: [3, 2],
            DRAW_CARDS: [10, 1],
            HOUSE: [3, 3],
            HOTEL: [2, 4],
            RENT_HIKE: [2, 1],
            SUPER_RENT: [3, 3],
            RENT_BLUE_GREEN: [2, 1],
            RENT_RED_YELLOW: [2, 1],
            RENT_ORANGE_PURPLE: [2, 1],
            RENT_BROWN_CYAN: [2, 1],
            RENT_BLACK_PINK: [2, 1],
        };

        assert.sameMembers(Object.keys(DECKS.actions), Object.keys(referenceActions));
        for (const [key, [count, value]] of Object.entries(referenceActions)) {
            assert.equal(DECKS.actions[key], count, `${key} count`);
            assert.equal(CARD_DEFINITIONS[key].value, value, `${key} value`);
        }
    });

    it('pairs each two-colour rent card with the reference colours', () => {
        assert.sameMembers(CARD_DEFINITIONS.RENT_BLUE_GREEN.ability.sets, ['blue', 'green']);
        assert.sameMembers(CARD_DEFINITIONS.RENT_RED_YELLOW.ability.sets, ['red', 'yellow']);
        assert.sameMembers(CARD_DEFINITIONS.RENT_ORANGE_PURPLE.ability.sets, ['orange', 'purple']);
        assert.sameMembers(CARD_DEFINITIONS.RENT_BROWN_CYAN.ability.sets, ['brown', 'cyan']);
        assert.sameMembers(CARD_DEFINITIONS.RENT_BLACK_PINK.ability.sets, ['black', 'pink']);
    });

    it('has the reference money and wild property cards', () => {
        assert.deepEqual(DECKS.cash, {
            CASH_10: 1,
            CASH_5: 2,
            CASH_4: 3,
            CASH_3: 3,
            CASH_2: 5,
            CASH_1: 6,
        });

        // key: [count, value]
        const referenceWilds = {
            SUPER_WILD_PROPERTY: [2, 0],
            WILD_PROPERTY_GREEN_BLUE: [1, 4],
            WILD_PROPERTY_GREEN_BLACK: [1, 4],
            WILD_PROPERTY_CYAN_BLACK: [1, 4],
            WILD_PROPERTY_PINK_BLACK: [1, 2],
            WILD_PROPERTY_CYAN_BROWN: [1, 1],
            WILD_PROPERTY_ORANGE_PURPLE: [2, 2],
            WILD_PROPERTY_RED_YELLOW: [2, 3],
        };

        assert.sameMembers(Object.keys(DECKS.wildProperties), Object.keys(referenceWilds));
        for (const [key, [count, value]] of Object.entries(referenceWilds)) {
            assert.equal(DECKS.wildProperties[key], count, `${key} count`);
            assert.equal(CARD_DEFINITIONS[key].value, value, `${key} value`);
        }
    });
});
