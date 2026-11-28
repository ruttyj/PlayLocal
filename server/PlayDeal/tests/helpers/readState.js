// Read-only peeks at a game's state for assertions, until views (E2) let tests check what a
// player would see instead.

// The card ids in a zone, bottom first.
const cardsIn = (game, zoneId) => {
    return game.getStateForTests().zones.cardsIn(zoneId);
};

// The card keys in a zone, bottom first.
const keysIn = (game, zoneId) => {
    const state = game.getStateForTests();
    return state.zones.cardsIn(zoneId).map(cardId => state.cards.get(cardId).key);
};

// A copy of the turn facts: { playerId, hasDrawn, actionsUsed, wantsToEnd }.
const turnOf = (game) => {
    return { ...game.getStateForTests().turn };
};

module.exports = {
    cardsIn,
    keysIn,
    turnOf,
};
