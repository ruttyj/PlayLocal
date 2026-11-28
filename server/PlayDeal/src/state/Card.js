// One card in a game: its id, its key and a link to its shared definition. The only state a
// card has of its own is activeSet, the set a property card currently counts towards.
class Card {
    constructor(id, key, definition) {
        this.id = id;
        this.key = key;
        this.definition = definition;

        // Property cards (wild or not) start on their first listed set; other cards have none.
        if (definition.type === 'property') {
            this.activeSet = definition.sets[0];
        } else {
            this.activeSet = null;
        }
    }

    hasTag(tag) {
        return this.definition.tags.includes(tag);
    }

    // Bank value; 0 when the definition gives none.
    value() {
        return this.definition.value || 0;
    }

    // Sets the card may sit in; [] for cards that aren't properties.
    sets() {
        return this.definition.sets || [];
    }
}

module.exports = Card;
