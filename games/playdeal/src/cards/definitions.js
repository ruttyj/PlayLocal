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
//   rentAugment  Rent Hike, played together with a rent card: { multiply }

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

// Every property is a place in Port Merrow, a made-up harbour city; each colour set is one of its
// districts (the district names are in propertySets.js).
const PROPERTY_CARDS = {
    PROPERTY_BLUE_1: propertyCard('Skyline Penthouse', 4, 'blue'),
    PROPERTY_BLUE_2: propertyCard('Cliffside Villa', 4, 'blue'),

    PROPERTY_GREEN_1: propertyCard('Fernwood Estate', 4, 'green'),
    PROPERTY_GREEN_2: propertyCard('Willow Commons', 4, 'green'),
    PROPERTY_GREEN_3: propertyCard('Mossgate Manor', 4, 'green'),

    PROPERTY_YELLOW_1: propertyCard('Corn Exchange', 3, 'yellow'),
    PROPERTY_YELLOW_2: propertyCard('Saffron Arcade', 3, 'yellow'),
    PROPERTY_YELLOW_3: propertyCard('Guildhall Lofts', 3, 'yellow'),

    PROPERTY_RED_1: propertyCard('Lantern Row', 3, 'red'),
    PROPERTY_RED_2: propertyCard('Clocktower Square', 3, 'red'),
    PROPERTY_RED_3: propertyCard('Ember Lane', 3, 'red'),

    PROPERTY_ORANGE_1: propertyCard('Cider Mill', 2, 'orange'),
    PROPERTY_ORANGE_2: propertyCard('Pumpkin Patch', 2, 'orange'),
    PROPERTY_ORANGE_3: propertyCard('Apricot Yard', 2, 'orange'),

    PROPERTY_BLACK_1: propertyCard('Harbour Ferry', 2, 'black', ['transport']),
    PROPERTY_BLACK_2: propertyCard('Crosstown Tram', 2, 'black', ['transport']),
    PROPERTY_BLACK_3: propertyCard('Night Bus', 2, 'black', ['transport']),
    PROPERTY_BLACK_4: propertyCard('Hilltop Cable Car', 2, 'black', ['transport']),

    PROPERTY_PURPLE_1: propertyCard('Velvet Theatre', 2, 'purple'),
    PROPERTY_PURPLE_2: propertyCard('Gallery Walk', 2, 'purple'),
    PROPERTY_PURPLE_3: propertyCard('Plum Street Studios', 2, 'purple'),

    PROPERTY_CYAN_1: propertyCard('Tidepool Pier', 1, 'cyan'),
    PROPERTY_CYAN_2: propertyCard('Gull Beach', 1, 'cyan'),
    PROPERTY_CYAN_3: propertyCard('Lighthouse Point', 1, 'cyan'),

    PROPERTY_PINK_1: propertyCard('Brightwire Grid', 2, 'pink', ['utility']),
    PROPERTY_PINK_2: propertyCard('Clearwell Reservoir', 2, 'pink', ['utility']),

    PROPERTY_BROWN_1: propertyCard('Rag Alley', 1, 'brown'),
    PROPERTY_BROWN_2: propertyCard('Tin Yard', 1, 'brown'),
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
        value: 1,
        tags: ['draw', 'bankable'],
        ability: { name: 'drawCards', amount: 2 },
    },
    HOSTILE_TAKEOVER: {
        type: 'action',
        name: 'Hostile Takeover',
        value: 5,
        tags: ['request', 'stealCollection', 'contestable', 'bankable'],
        ability: { name: 'stealCollection', target: 'one' },
    },
    STEAL_PROPERTY: {
        type: 'action',
        name: 'Steal Property',
        value: 3,
        tags: ['request', 'stealProperty', 'contestable', 'bankable'],
        ability: { name: 'stealProperty', target: 'one' },
    },
    SWAP_PROPERTY: {
        type: 'action',
        name: 'Swap Properties',
        value: 3,
        tags: ['request', 'swapProperty', 'contestable', 'bankable'],
        ability: { name: 'swapProperty', target: 'one' },
    },
    DEBT_CALL: {
        type: 'action',
        name: 'Debt Call',
        value: 3,
        tags: ['request', 'collectValue', 'contestable', 'bankable'],
        ability: { name: 'collectValue', amount: 5, target: 'one' },
    },
    BLOCK_PARTY: {
        type: 'action',
        name: 'Block Party',
        value: 2,
        tags: ['request', 'collectValue', 'contestable', 'bankable'],
        ability: { name: 'collectValue', amount: 2, target: 'all' },
    },

    // No ability: it is only played through the sayNo command.
    NOPE: {
        type: 'action',
        name: 'Nope',
        value: 4,
        tags: ['declineRequest', 'contestable', 'bankable'],
    },

    // No ability of its own: it is played together with a rent card.
    RENT_HIKE: {
        type: 'action',
        name: 'Rent Hike',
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

    SUPER_RENT: rentCard(3, 'one', ALL_COLOR_SETS),
    RENT_BLUE_GREEN: rentCard(1, 'all', ['blue', 'green']),
    RENT_ORANGE_PURPLE: rentCard(1, 'all', ['orange', 'purple']),
    RENT_BLACK_PINK: rentCard(1, 'all', ['black', 'pink']),
    RENT_RED_YELLOW: rentCard(1, 'all', ['red', 'yellow']),
    RENT_BROWN_CYAN: rentCard(1, 'all', ['cyan', 'brown']),
};

const CARD_DEFINITIONS = {
    ...CASH_CARDS,
    ...PROPERTY_CARDS,
    ...WILD_PROPERTY_CARDS,
    ...ACTION_CARDS,
};

export {
    CARD_DEFINITIONS,
    AMBIGUOUS_SET,
    ALL_COLOR_SETS,
};
