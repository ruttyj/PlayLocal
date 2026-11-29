import { CARD_DEFINITIONS } from './definitions.js';

// Each colour set: its district name in Port Merrow (display only), display colour, the tags its
// property cards carry, and the rent charged for a collection holding that many of its cards
// ({ cardCount: rent }).
const PROPERTY_SETS = {
    blue: {
        name: 'Summit Heights',
        colorCode: '#134bbf',
        tags: [],
        rent: { 1: 3, 2: 8 },
    },
    green: {
        name: 'Greenbelt',
        colorCode: '#049004',
        tags: [],
        rent: { 1: 2, 2: 4, 3: 7 },
    },
    yellow: {
        name: 'Market Quarter',
        colorCode: '#e8c700',
        tags: [],
        rent: { 1: 2, 2: 4, 3: 6 },
    },
    red: {
        name: 'Old Town',
        colorCode: '#a50c0c',
        tags: [],
        rent: { 1: 2, 2: 3, 3: 6 },
    },
    orange: {
        name: 'Orchard End',
        colorCode: '#ff7100',
        tags: [],
        rent: { 1: 1, 2: 3, 3: 5 },
    },
    black: {
        name: 'Transit Lines',
        colorCode: '#404040',
        tags: ['transport'],
        rent: { 1: 1, 2: 2, 3: 3, 4: 4 },
    },
    purple: {
        name: 'Arts District',
        colorCode: '#940194',
        tags: [],
        rent: { 1: 1, 2: 2, 3: 4 },
    },
    cyan: {
        name: 'Waterfront',
        colorCode: '#00b3d6',
        tags: [],
        rent: { 1: 1, 2: 2, 3: 3 },
    },
    pink: {
        name: 'Utilities',
        colorCode: '#d27eae',
        tags: ['utility'],
        rent: { 1: 1, 2: 2 },
    },
    brown: {
        name: 'Backstreets',
        colorCode: '#824b00',
        tags: [],
        rent: { 1: 1, 2: 2 },
    },
};

// A set is full when it holds as many cards as there are normal (non-wild) property card
// definitions for it, so the size is counted rather than typed in.
const countSetSizes = (definitions) => {
    const sizes = {};
    for (const definition of Object.values(definitions)) {
        const isNormalProperty = definition.type === 'property'
            && !definition.tags.includes('wildProperty');
        if (!isNormalProperty) {
            continue;
        }

        const set = definition.sets[0];
        sizes[set] = (sizes[set] || 0) + 1;
    }
    return sizes;
};

const SET_SIZES = countSetSizes(CARD_DEFINITIONS);

// Throws for a code that isn't one of PROPERTY_SETS (including the super wild's 'ambiguous'),
// so a typo can't quietly read as a set that is never full.
const getSetSize = (code) => {
    if (!PROPERTY_SETS[code]) {
        throw new Error(`"${code}" is not a property set code`);
    }
    return SET_SIZES[code];
};

export {
    PROPERTY_SETS,
    getSetSize,
};
