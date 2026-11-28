// Turns a deck list ({ CARD_KEY: count }) into plain card records { id, key, definition }.
// Ids start at 1 and are given out in deck-list order, so the same list always gives the same ids.
const buildCards = (definitions, deckList) => {
    const cards = [];
    let nextId = 1;

    for (const [key, count] of Object.entries(deckList)) {
        const definition = definitions[key];
        if (!definition) {
            throw new Error(`The deck lists "${key}", but no card definition has that key`);
        }

        for (let copy = 0; copy < count; copy += 1) {
            cards.push({ id: nextId, key, definition });
            nextId += 1;
        }
    }
    return cards;
};

// Adds several deck lists together, keeping the order keys first appear in:
// combineDecks({ A: 1 }, { B: 2, A: 1 }) -> { A: 2, B: 2 }
const combineDecks = (...deckLists) => {
    const combined = {};
    for (const deckList of deckLists) {
        for (const [key, count] of Object.entries(deckList)) {
            combined[key] = (combined[key] || 0) + count;
        }
    }
    return combined;
};

module.exports = {
    buildCards,
    combineDecks,
};
