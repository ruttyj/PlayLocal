import { Card as CoreCard } from '@play/core';

// A PlayDeal card: @play/core's Card plus accessors over PlayDeal's definitions. The only state
// a card has of its own is activeSet, the set a property card currently counts towards; it
// lives in the card's state bag, so views show it like any other card state.
class Card extends CoreCard {
    constructor(id, key, definition) {
        super(id, key, definition);

        // Property cards (wild or not) start on their first listed set; other cards have none.
        if (definition.type === 'property') {
            this.state.activeSet = definition.sets[0];
        } else {
            this.state.activeSet = null;
        }
    }

    get activeSet() {
        return this.state.activeSet;
    }

    set activeSet(set) {
        this.state.activeSet = set;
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

// The card factory PlayDeal hands to @play/core's CardStore.
const createCard = (id, key, definition) => {
    return new Card(id, key, definition);
};

export default Card;
export { createCard };
