// Every card the game knows about, keyed by card key. A deck list (see decks.js) says how many
// copies of each key go into a game.
//
// Shape of a definition:
//   type      'cash' | 'property' | 'action'
//   name      display name (optional; cash and wild cards have none)
//   value     bank value
//   tags      tag strings, same values as the old engine's Card.TAG_*
//   sets      property cards only: the set codes the card can sit in. A card starts in sets[0].
//   ability   action cards played with playAction: { name, ...settings for that ability }
//   building  houses and hotels, placed with addBuilding: { kind, rentIncrease, requires }
//   rentAugment  Double the Rent, played together with a rent card: { multiply }

const AMBIGUOUS_SET = 'ambiguous';

const ALL_COLOR_SETS = [
    'blue',
    'green',
    'yellow',
    'red',
    'orange',
    'black',
    'purple',
    'cyan',
    'pink',
    'brown',
];

// --- Builders for the repetitive card kinds ------------------------------------

const cashCard = (value) => {
    return {
        type: 'cash',
        value,
        tags: ['bankable', 'cash'],
    };
};

// setTags are the tags of the card's set (black is 'transport', pink is 'utility').
const propertyCard = (name, value, set, setTags = []) => {
    return {
        type: 'property',
        name,
        value,
        tags: ['property', ...setTags],
        sets: [set],
    };
};

// sets[0] is the set the old engine put the card in when it was created.
const wildPropertyCard = (value, sets) => {
    return {
        type: 'property',
        value,
        tags: ['property', 'wildProperty'],
        sets,
    };
};

const rentCard = (value, target, sets) => {
    return {
        type: 'action',
        name: 'Rent',
        value,
        tags: ['request', 'rent', 'contestable', 'bankable'],
        ability: { name: 'chargeRent', target, sets },
    };
};

// --- Cash ----------------------------------------------------------------------

const CASH_CARDS = {
    CASH_1: cashCard(1),
    CASH_2: cashCard(2),
    CASH_3: cashCard(3),
    CASH_4: cashCard(4),
    CASH_5: cashCard(5),
    CASH_10: cashCard(10),
};

// --- Properties ----------------------------------------------------------------

const PROPERTY_CARDS = {
    PROPERTY_BLUE_1: propertyCard('Penthouse Suite', 4, 'blue'),
    PROPERTY_BLUE_2: propertyCard('Lake Side', 4, 'blue'),

    PROPERTY_GREEN_1: propertyCard('National Park', 4, 'green'),
    PROPERTY_GREEN_2: propertyCard('North of Nowhere', 4, 'green'),
    PROPERTY_GREEN_3: propertyCard('The Booneys', 4, 'green'),

    PROPERTY_YELLOW_1: propertyCard('College Dorms', 3, 'yellow'),
    PROPERTY_YELLOW_2: propertyCard('Thrift Shop', 3, 'yellow'),
    PROPERTY_YELLOW_3: propertyCard("Friend's Couch", 3, 'yellow'),

    PROPERTY_RED_1: propertyCard('Papa Fried Chicken', 2, 'red'),
    PROPERTY_RED_2: propertyCard('McDo', 2, 'red'),
    PROPERTY_RED_3: propertyCard('Pizza Place', 2, 'red'),

    PROPERTY_ORANGE_1: propertyCard('Hill-Billy Hay Stack', 2, 'orange'),
    PROPERTY_ORANGE_2: propertyCard('Trailer Park', 2, 'orange'),
    PROPERTY_ORANGE_3: propertyCard('The local bar', 2, 'orange'),

    PROPERTY_BLACK_1: propertyCard('Metro Lines', 2, 'black', ['transport']),
    PROPERTY_BLACK_2: propertyCard('Zuber', 2, 'black', ['transport']),
    PROPERTY_BLACK_3: propertyCard('Taxi Company', 2, 'black', ['transport']),
    PROPERTY_BLACK_4: propertyCard('Bus Company', 2, 'black', ['transport']),

    PROPERTY_PURPLE_1: propertyCard('Hair Salon', 2, 'purple'),
    PROPERTY_PURPLE_2: propertyCard('Spa', 2, 'purple'),
    PROPERTY_PURPLE_3: propertyCard('Yoga', 2, 'purple'),

    PROPERTY_CYAN_1: propertyCard('Water Park', 1, 'cyan'),
    PROPERTY_CYAN_2: propertyCard('The Local Beach', 1, 'cyan'),
    PROPERTY_CYAN_3: propertyCard('AquaLand', 1, 'cyan'),

    PROPERTY_PINK_1: propertyCard('Internet provider', 2, 'pink', ['utility']),
    PROPERTY_PINK_2: propertyCard('Streaming Services', 2, 'pink', ['utility']),

    PROPERTY_BROWN_1: propertyCard('Cardboard Box', 1, 'brown'),
    PROPERTY_BROWN_2: propertyCard('Trash bin', 1, 'brown'),
};

// --- Wild properties -----------------------------------------------------------

const WILD_PROPERTY_CARDS = {
    // The super wild starts in the ambiguous set: on its own it belongs to no colour until it
    // is moved into one (old engine behaviour). It has no bank value.
    SUPER_WILD_PROPERTY: {
        type: 'property',
        value: 0,
        tags: ['property', 'wildProperty', 'superWildProperty', AMBIGUOUS_SET],
        sets: [AMBIGUOUS_SET, ...ALL_COLOR_SETS],
    },
    WILD_PROPERTY_RED_YELLOW: wildPropertyCard(3, ['red', 'yellow']),
    WILD_PROPERTY_GREEN_BLUE: wildPropertyCard(4, ['blue', 'green']),
    WILD_PROPERTY_CYAN_BROWN: wildPropertyCard(1, ['brown', 'cyan']),
    WILD_PROPERTY_CYAN_BLACK: wildPropertyCard(4, ['cyan', 'black']),
    WILD_PROPERTY_GREEN_BLACK: wildPropertyCard(4, ['green', 'black']),
    WILD_PROPERTY_PINK_BLACK: wildPropertyCard(2, ['pink', 'black']),
    WILD_PROPERTY_ORANGE_PURPLE: wildPropertyCard(2, ['purple', 'orange']),
};

// --- Actions -------------------------------------------------------------------

const ACTION_CARDS = {
    DRAW_CARDS: {
        type: 'action',
        name: 'Draw Cards',
        value: 3,
        tags: ['draw', 'bankable'],
        ability: { name: 'drawCards', amount: 2 },
    },
    DEAL_BREAKER: {
        type: 'action',
        name: 'Steal Collection',
        value: 5,
        tags: ['request', 'stealCollection', 'contestable', 'bankable'],
        ability: { name: 'stealCollection', target: 'one' },
    },
    STEAL_PROPERTY: {
        type: 'action',
        name: 'Steal property',
        value: 3,
        tags: ['request', 'stealProperty', 'contestable', 'bankable'],
        ability: { name: 'stealProperty', target: 'one' },
    },
    SWAP_PROPERTY: {
        type: 'action',
        name: 'Swap properties',
        value: 3,
        tags: ['request', 'swapProperty', 'contestable', 'bankable'],
        ability: { name: 'swapProperty', target: 'one' },
    },
    DEBT_COLLECTOR: {
        type: 'action',
        name: 'Debt collector',
        value: 3,
        tags: ['request', 'collectValue', 'contestable', 'bankable'],
        ability: { name: 'collectValue', amount: 5, target: 'one' },
    },
    BIRTHDAY: {
        type: 'action',
        name: "It's my birthday!",
        value: 2,
        tags: ['request', 'collectValue', 'contestable', 'bankable'],
        ability: { name: 'collectValue', amount: 2, target: 'all' },
    },

    // No ability: it is only played through the sayNo command.
    NOPE: {
        type: 'action',
        name: 'Just say no',
        value: 4,
        tags: ['declineRequest', 'contestable', 'bankable'],
    },

    // No ability of its own: it is played together with a rent card.
    DOUBLE_THE_RENT: {
        type: 'action',
        name: 'Double the rent',
        value: 1,
        tags: ['rentAugment', 'contestable', 'bankable'],
        rentAugment: { multiply: 2 },
    },

    HOUSE: {
        type: 'action',
        name: 'House',
        value: 3,
        tags: ['setAugment', 'house', 'bankable'],
        building: {
            kind: 'house',
            rentIncrease: 3,
            requires: {
                fullSet: true,
                // One house per set, and never on utilities or transport.
                withoutTagsInSet: ['house', 'utility', 'transport'],
            },
        },
    },
    HOTEL: {
        type: 'action',
        name: 'Hotel',
        value: 4,
        tags: ['setAugment', 'hotel', 'bankable'],
        building: {
            kind: 'hotel',
            rentIncrease: 4,
            requires: {
                fullSet: true,
                // One hotel per set, and only on top of a house.
                withoutTagsInSet: ['hotel'],
                withTagsInSet: ['house'],
            },
        },
    },

    SUPER_RENT: rentCard(4, 'one', ALL_COLOR_SETS),
    RENT_BLUE_GREEN: rentCard(1, 'all', ['blue', 'green']),
    RENT_ORANGE_PURPLE: rentCard(1, 'all', ['orange', 'purple']),
    RENT_BLACK_PINK: rentCard(1, 'all', ['black', 'pink']),
    RENT_YELLOW_ORANGE: rentCard(1, 'all', ['yellow', 'orange']),
    RENT_BROWN_CYAN: rentCard(1, 'all', ['cyan', 'brown']),
};

const CARD_DEFINITIONS = {
    ...CASH_CARDS,
    ...PROPERTY_CARDS,
    ...WILD_PROPERTY_CARDS,
    ...ACTION_CARDS,
};

module.exports = {
    CARD_DEFINITIONS,
    AMBIGUOUS_SET,
    ALL_COLOR_SETS,
};
