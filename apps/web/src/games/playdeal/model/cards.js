// PlayDeal cards as the table draws and names them. Everything is read from the view: the card
// definitions in play (view.definitions) and the districts (view.propertySets), so the client
// never keeps its own copy of the rules.
//
// A card in the view is { id, key, activeSet }; its definition is view.definitions[key]
// ({ type: 'cash' | 'property' | 'action', name?, value, tags, sets?, ability?, building?,
// rentAugment? }).

// Tones for the cards that have no district of their own (A3: the band carries the colour).
// Action cards are drawn on a dark body, so their tones are bright enough to read on ink.
const MONEY_TONE = '#a8790f';
const ACTION_TONE = '#5a64d8';
const NOPE_TONE = '#d8344a';
const BUILDING_TONE = '#b07a3a';
const NO_DISTRICT_TONE = '#6d6a7c';

// The super wild sits in this set until it joins a coloured collection.
export const AMBIGUOUS_SET = 'ambiguous';

// --- Definitions and districts -----------------------------------------------

export function definitionOf(view, card) {
    return view.definitions[card.key];
}

export function hasTag(view, card, tag) {
    return definitionOf(view, card).tags.includes(tag);
}

export function cardValue(view, card) {
    return definitionOf(view, card).value;
}

export function isProperty(view, card) {
    return definitionOf(view, card).type === 'property';
}

export function isWild(view, card) {
    return hasTag(view, card, 'wildProperty');
}

export function isSuperWild(view, card) {
    return hasTag(view, card, 'superWildProperty');
}

export function isBuilding(view, card) {
    return Boolean(definitionOf(view, card).building);
}

/** 'Old Town' for 'red'; 'No district yet' for the super wild's ambiguous set. */
export function districtName(view, set) {
    return view.propertySets[set]?.name ?? 'No district yet';
}

export function districtColor(view, set) {
    return view.propertySets[set]?.colorCode ?? NO_DISTRICT_TONE;
}

/** How many cards complete the district: its rent table runs up to the full set. */
export function districtSize(view, set) {
    const rent = view.propertySets[set]?.rent;
    if (!rent) {
        return 0;
    }

    let size = 0;
    for (const count of Object.keys(rent)) {
        size = Math.max(size, Number(count));
    }
    return size;
}

/** The district's rent as ladder rows: [[1, 2], [2, 3], [3, 6]]. */
export function rentLadder(view, set) {
    const rent = view.propertySets[set]?.rent ?? {};
    const rows = [];
    for (const [count, amount] of Object.entries(rent)) {
        rows.push([Number(count), amount]);
    }
    rows.sort((a, b) => a[0] - b[0]);
    return rows;
}

/** The set a property card is in now: its activeSet, else the first set it can sit in. */
export function currentSet(view, card) {
    return card.activeSet ?? definitionOf(view, card).sets?.[0] ?? null;
}

/** A two-set wild's other set, or null. */
export function otherSet(view, card) {
    const sets = definitionOf(view, card).sets ?? [];
    const active = currentSet(view, card);
    for (const set of sets) {
        if (set !== active && set !== AMBIGUOUS_SET) {
            return set;
        }
    }
    return null;
}

// --- Names ---------------------------------------------------------------

/** The rent card's districts as words: 'Old Town / Market Quarter', or 'any district'. */
function rentDistricts(view, definition) {
    const sets = definition.ability.sets;
    if (sets.length > 2) {
        return 'any district';
    }
    return sets.map((set) => districtName(view, set)).join(' / ');
}

/** A short name for any card: 'Lantern Row', 'Money 3', 'Wild (Old Town)', 'Debt Call'. */
export function cardName(view, card) {
    const definition = definitionOf(view, card);
    if (definition.type === 'cash') {
        return `Money ${definition.value}`;
    }
    if (isSuperWild(view, card)) {
        return 'Super wild';
    }
    if (isWild(view, card)) {
        return `Wild (${districtName(view, currentSet(view, card))})`;
    }
    if (definition.ability?.name === 'chargeRent') {
        return `Rent (${rentDistricts(view, definition)})`;
    }
    return definition.name ?? 'Card';
}

/** What an action card does, in a few words ('One player pays 5'); null for other cards. */
export function actionSummary(view, card) {
    const definition = definitionOf(view, card);
    const ability = definition.ability;
    if (definition.tags.includes('declineRequest')) {
        return 'Cancel an action';
    }
    if (definition.rentAugment) {
        return `Rent ×${definition.rentAugment.multiply}`;
    }
    if (definition.building) {
        return `+${definition.building.rentIncrease} rent`;
    }
    if (!ability) {
        return null;
    }

    if (ability.name === 'drawCards') {
        return `Draw ${ability.amount}`;
    }
    if (ability.name === 'stealCollection') {
        return 'Take a full set';
    }
    if (ability.name === 'stealProperty') {
        return 'Take a property';
    }
    if (ability.name === 'swapProperty') {
        return 'Swap properties';
    }
    if (ability.name === 'collectValue') {
        if (ability.target === 'all') {
            return `Everyone pays ${ability.amount}`;
        }
        return `One player pays ${ability.amount}`;
    }
    if (ability.name === 'chargeRent') {
        if (ability.target === 'all') {
            return 'Everyone pays';
        }
        return 'One player pays';
    }
    return null;
}

/** A sentence for the card inspector: what the card is and what it can do. */
export function cardDescription(view, card) {
    const definition = definitionOf(view, card);
    if (definition.type === 'cash') {
        return `Money worth ${definition.value}. Bank it to pay debts and rent.`;
    }
    if (isSuperWild(view, card)) {
        return 'Joins any district. It has no bank value, so it can never pay a debt.';
    }
    if (isWild(view, card)) {
        const districts = definition.sets.map((set) => districtName(view, set)).join(' or ');
        return `Counts as ${districts}. Flip it to change district. Worth ${definition.value}.`;
    }
    if (definition.type === 'property') {
        return `${districtName(view, currentSet(view, card))}: ${districtSize(view, currentSet(view, card))} make a full set. Worth ${definition.value}.`;
    }
    if (definition.ability?.name === 'chargeRent') {
        return `Charge rent for one of your ${rentDistricts(view, definition)} districts. ${actionSummary(view, card)}. Or bank it for ${definition.value}.`;
    }
    if (definition.building) {
        return `Add to a full set to raise its rent by ${definition.building.rentIncrease}. Or bank it for ${definition.value}.`;
    }
    return `${actionSummary(view, card) ?? definition.name}. Or bank it for ${definition.value}.`;
}

// --- Faces ---------------------------------------------------------------

// A card's look for ui-kit's Card: { face, className, style }. Each kind of card has its own
// body, drawn by playdeal.css on top of the A3 frame, so the kinds tell apart at a glance and
// even at the smallest size:
//   pd-card--property  an ivory deed framed in its district colour
//   pd-card--wild      the whole card in both district colours (--set and --set2); with
//                      pd-card--rainbow, a rainbow (the super wild)
//   pd-card--rent      a dark action card with a disc in its district colours (or a rainbow)
//   pd-card--action    a dark card in a bright tone
//   pd-card--money     a gold banknote

function propertyLook(view, card) {
    const definition = definitionOf(view, card);
    const set = currentSet(view, card);
    const name = districtName(view, set);
    return {
        face: {
            tone: districtColor(view, set),
            band: name,
            value: definition.value,
            title: definition.name,
            ladder: rentLadder(view, set),
            ariaLabel: `${definition.name}, ${name}, worth ${definition.value}`,
        },
        className: 'pd-card--property',
    };
}

function wildLook(view, card) {
    const definition = definitionOf(view, card);
    const set = currentSet(view, card);
    const other = otherSet(view, card);
    return {
        face: {
            tone: districtColor(view, set),
            band: 'Wild',
            value: definition.value,
            title: districtName(view, set),
            ladder: rentLadder(view, set),
            ariaLabel: `Wild property, in ${districtName(view, set)}, can be ${districtName(view, other)}, worth ${definition.value}`,
        },
        className: 'pd-card--wild',
        style: { '--set2': districtColor(view, other) },
    };
}

// A super wild keeps its 'ambiguous' set in the view even inside a coloured district, so the
// district it sits in (collectionSet) names it there.
function superWildLook(view, card, collectionSet) {
    const set = collectionSet ?? currentSet(view, card);
    let title = 'Any district';
    if (set !== AMBIGUOUS_SET) {
        title = districtName(view, set);
    }
    return {
        face: {
            tone: districtColor(view, set),
            band: 'Wild',
            title,
            big: '★',
            label: 'Joins any set',
            ariaLabel: `Super wild property, ${title}, no bank value`,
        },
        className: 'pd-card--wild pd-card--rainbow',
    };
}

function cashLook(view, card) {
    const value = cardValue(view, card);
    return {
        face: { tone: MONEY_TONE, big: String(value), corner: String(value), label: 'Money', ariaLabel: `Money ${value}` },
        className: 'pd-card--money',
    };
}

function rentLook(view, card) {
    const definition = definitionOf(view, card);
    const sets = definition.ability.sets;
    const face = {
        tone: districtColor(view, sets[0]),
        band: 'Rent',
        value: definition.value,
        title: rentDistricts(view, definition),
        label: actionSummary(view, card),
        ariaLabel: `Rent card, ${rentDistricts(view, definition)}, ${actionSummary(view, card)}, worth ${definition.value}`,
    };
    if (sets.length > 2) {
        face.title = 'Any district';
        return { face, className: 'pd-card--rent pd-card--rainbow' };
    }
    return { face, className: 'pd-card--rent', style: { '--set2': districtColor(view, sets[1]) } };
}

function actionLook(view, card) {
    const definition = definitionOf(view, card);
    let tone = ACTION_TONE;
    let band = 'Action';
    let big;
    if (definition.tags.includes('declineRequest')) {
        tone = NOPE_TONE;
        big = '✕';
    } else if (definition.building) {
        tone = BUILDING_TONE;
        band = 'Building';
    } else if (definition.rentAugment) {
        big = `×${definition.rentAugment.multiply}`;
    }

    return {
        face: {
            tone,
            band,
            value: definition.value,
            title: definition.name,
            big,
            label: actionSummary(view, card),
            ariaLabel: `${definition.name}, ${actionSummary(view, card)}, worth ${definition.value}`,
        },
        className: 'pd-card--action',
    };
}

/**
 * { face, className?, style? } for a card in the view; a face-down look for null.
 * collectionSet: the set of the district the card is drawn in, if it is in one.
 */
export function cardLook(view, card, { collectionSet } = {}) {
    if (!card) {
        return { face: null };
    }

    const definition = definitionOf(view, card);
    if (!definition) {
        return { face: null };
    }
    if (definition.type === 'cash') {
        return cashLook(view, card);
    }
    if (isSuperWild(view, card)) {
        return superWildLook(view, card, collectionSet);
    }
    if (isWild(view, card)) {
        return wildLook(view, card);
    }
    if (definition.type === 'property') {
        return propertyLook(view, card);
    }
    if (definition.ability?.name === 'chargeRent') {
        return rentLook(view, card);
    }
    return actionLook(view, card);
}

// --- Finding cards ---------------------------------------------------------

function addZone(index, cards, zoneId, ownerId) {
    for (const card of cards) {
        index.set(card.id, { card, zoneId, ownerId });
    }
}

/**
 * Every card the view shows, by id: Map(id -> { card, zoneId, ownerId }). ownerId is null for
 * the shared piles (active, discard) and the request author for pending cards.
 */
export function indexCards(view) {
    const index = new Map();
    addZone(index, view.hand, `hand:${view.viewerId}`, view.viewerId);
    for (const player of view.players) {
        addZone(index, player.bank, `bank:${player.id}`, player.id);
        for (const collection of player.collections) {
            addZone(index, collection.cards, `collection:${collection.id}`, player.id);
        }
    }
    addZone(index, view.active, 'active', null);
    addZone(index, view.discard, 'discard', null);
    for (const pending of view.pending) {
        const request = view.requests.find((candidate) => candidate.id === pending.requestId);
        addZone(index, pending.cards, `pending:${pending.requestId}`, request?.authorId ?? null);
    }
    return index;
}
