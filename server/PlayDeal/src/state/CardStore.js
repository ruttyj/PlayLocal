const Card = require('./Card');
const { buildCards } = require('../cards/buildCards');

// Every card in one game, by id. Built once from a deck list; cards are never added or removed
// afterwards (where a card is lives in the ZoneStore, not here).
class CardStore {
    constructor(definitions, deckList) {
        this._cards = new Map();

        for (const record of buildCards(definitions, deckList)) {
            this._cards.set(record.id, new Card(record.id, record.key, record.definition));
        }
    }

    // The card with this id, or null if the game has no such card.
    get(id) {
        return this._cards.get(id) || null;
    }

    // All cards, in id order.
    all() {
        return [...this._cards.values()];
    }

    // All card ids, in order.
    ids() {
        return [...this._cards.keys()];
    }
}

module.exports = CardStore;
