// One physical card in a match. Many cards can share one definition (three copies of the same
// card), so what the card *is* lives in the definition and only what can differ between copies
// lives on the card:
//   id          a whole number from 1, unique in the match (see CardStore)
//   key         the definition's key in the game's definitions, e.g. 'CASH_5'
//   definition  the shared definition: whatever the game needs, plus an optional tags list
//   state       a plain-data bag for what can change during play (a wild card's chosen set,
//               a face-up flag). Views show it to whoever may see the card, so keep it to
//               plain JSON values.
// A game extends Card when it wants named accessors over its definition or state.
class Card {
    constructor(id, key, definition) {
        this.id = id;
        this.key = key;
        this.definition = definition;
        this.state = {};
    }

    // Whether the definition lists the tag; a definition without tags has none.
    hasTag(tag) {
        const tags = this.definition.tags || [];
        return tags.includes(tag);
    }
}

// The card as plain data a player may be shown: its id, key and state. Only for cards the
// player may see: a hidden card's id gives it away (ids are handed out in deck order).
const viewCard = (card) => {
    return { id: card.id, key: card.key, ...structuredClone(card.state) };
};

export default Card;
export { viewCard };
