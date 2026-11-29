import Card from './Card.js';
import { buildCards } from './buildCards.js';

// Every card in one match, by id. Built once from the game's definitions and a deck list; cards
// are never added or removed afterwards (where a card is lives in the ZoneStore, not here).
//
// definitions: { KEY: definition } for every card the game has.
// deckList: { KEY: count } for this match's deck; ids are given out in its order, from 1.
// createCard: (id, key, definition) -> a Card (or subclass) for each copy. Games pass one to
//             give their cards accessors or a starting state; the default makes a plain Card.
class CardStore {
    constructor(definitions, deckList, createCard = createPlainCard) {
        this._cards = new Map();

        for (const record of buildCards(definitions, deckList)) {
            this._cards.set(record.id, createCard(record.id, record.key, record.definition));
        }
    }

    // The card with this id, or null when the match has no such card. Ids come from clients,
    // so a malformed one is simply not found.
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

    // The definition of every card in this match, by key, as copies: what a client needs to
    // draw the cards without hard-coding them.
    definitionsInPlay() {
        const definitions = {};
        for (const card of this._cards.values()) {
            if (!Object.hasOwn(definitions, card.key)) {
                definitions[card.key] = structuredClone(card.definition);
            }
        }
        return definitions;
    }
}

const createPlainCard = (id, key, definition) => {
    return new Card(id, key, definition);
};

export default CardStore;
