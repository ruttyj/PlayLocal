// PlayFlip's cards: 94 in all.
//   numbers    0-12, each number N appearing N times (one 0): 79 cards
//   modifiers  +2, +4, +6, +8, +10 and one x2: 6 cards
//   actions    Lock In, Triple Draw and Lifeline, three of each: 9 cards
//
// A definition says what the card is: { kind, name, ... } with
//   number cards    number
//   modifier cards  bonus (added to the round score) or multiplier (applied to the numbers)
//   action cards    action, one of ActionId

const CardKind = Object.freeze({
    NUMBER: 'number',
    MODIFIER: 'modifier',
    ACTION: 'action',
});

const ActionId = Object.freeze({
    LOCK_IN: 'lockIn',         // the drawer picks an active player, who banks and is out for the round
    TRIPLE_DRAW: 'tripleDraw', // the drawer picks an active player, who must take the next three cards
    LIFELINE: 'lifeline',      // kept; cancels the holder's next duplicate number
});

const HIGHEST_NUMBER = 12;
const BONUSES = [2, 4, 6, 8, 10];
const ACTION_COPIES = 3;

// --- Definitions and deck list ----------------------------------------

const numberKey = (number) => {
    return `NUMBER_${number}`;
};

const bonusKey = (bonus) => {
    return `PLUS_${bonus}`;
};

// The one 0 card, then N copies of each number N.
const addNumberCards = (definitions, deckList) => {
    for (let number = 0; number <= HIGHEST_NUMBER; number += 1) {
        const key = numberKey(number);
        definitions[key] = { kind: CardKind.NUMBER, name: String(number), number };
        deckList[key] = Math.max(number, 1);
    }
};

const addModifierCards = (definitions, deckList) => {
    for (const bonus of BONUSES) {
        const key = bonusKey(bonus);
        definitions[key] = { kind: CardKind.MODIFIER, name: `+${bonus}`, bonus };
        deckList[key] = 1;
    }
    definitions.TIMES_2 = { kind: CardKind.MODIFIER, name: 'x2', multiplier: 2 };
    deckList.TIMES_2 = 1;
};

const addActionCards = (definitions, deckList) => {
    definitions.LOCK_IN = { kind: CardKind.ACTION, name: 'Lock In', action: ActionId.LOCK_IN };
    definitions.TRIPLE_DRAW = { kind: CardKind.ACTION, name: 'Triple Draw', action: ActionId.TRIPLE_DRAW };
    definitions.LIFELINE = { kind: CardKind.ACTION, name: 'Lifeline', action: ActionId.LIFELINE };
    deckList.LOCK_IN = ACTION_COPIES;
    deckList.TRIPLE_DRAW = ACTION_COPIES;
    deckList.LIFELINE = ACTION_COPIES;
};

const buildCardTables = () => {
    const definitions = {};
    const deckList = {};
    addNumberCards(definitions, deckList);
    addModifierCards(definitions, deckList);
    addActionCards(definitions, deckList);
    return { definitions, deckList };
};

const { definitions: CARD_DEFINITIONS, deckList: DECK_LIST } = buildCardTables();

// --- Questions about a card -------------------------------------------

const isNumberCard = (card) => {
    return card.definition.kind === CardKind.NUMBER;
};

const isModifierCard = (card) => {
    return card.definition.kind === CardKind.MODIFIER;
};

const isActionCard = (card, actionId) => {
    return card.definition.kind === CardKind.ACTION && card.definition.action === actionId;
};

export {
    CardKind,
    ActionId,
    CARD_DEFINITIONS,
    DECK_LIST,
    numberKey,
    bonusKey,
    isNumberCard,
    isModifierCard,
    isActionCard,
};
