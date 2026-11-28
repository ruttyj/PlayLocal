const { combineDecks } = require('./buildCards');

// Deck lists: { CARD_KEY: count }. Card ids follow the order of the keys, so the orders below
// match the order the old CardManager created cards in.

const cash = {
    CASH_10: 1,
    CASH_5: 2,
    CASH_4: 3,
    CASH_3: 3,
    CASH_2: 5,
    CASH_1: 6,
};

const properties = {
    PROPERTY_BLUE_1: 1,
    PROPERTY_BLUE_2: 1,
    PROPERTY_GREEN_1: 1,
    PROPERTY_GREEN_2: 1,
    PROPERTY_GREEN_3: 1,
    PROPERTY_YELLOW_1: 1,
    PROPERTY_YELLOW_2: 1,
    PROPERTY_YELLOW_3: 1,
    PROPERTY_RED_1: 1,
    PROPERTY_RED_2: 1,
    PROPERTY_RED_3: 1,
    PROPERTY_ORANGE_1: 1,
    PROPERTY_ORANGE_2: 1,
    PROPERTY_ORANGE_3: 1,
    PROPERTY_BLACK_1: 1,
    PROPERTY_BLACK_2: 1,
    PROPERTY_BLACK_3: 1,
    PROPERTY_BLACK_4: 1,
    PROPERTY_PURPLE_1: 1,
    PROPERTY_PURPLE_2: 1,
    PROPERTY_PURPLE_3: 1,
    PROPERTY_CYAN_1: 1,
    PROPERTY_CYAN_2: 1,
    PROPERTY_CYAN_3: 1,
    PROPERTY_PINK_1: 1,
    PROPERTY_PINK_2: 1,
    PROPERTY_BROWN_1: 1,
    PROPERTY_BROWN_2: 1,
};

const wildProperties = {
    SUPER_WILD_PROPERTY: 2,
    WILD_PROPERTY_ORANGE_PURPLE: 2,
    WILD_PROPERTY_PINK_BLACK: 1,
    WILD_PROPERTY_GREEN_BLACK: 1,
    WILD_PROPERTY_CYAN_BLACK: 1,
    WILD_PROPERTY_CYAN_BROWN: 1,
    WILD_PROPERTY_GREEN_BLUE: 1,
    WILD_PROPERTY_RED_YELLOW: 2,
};

const actions = {
    DRAW_CARDS: 10,
    DEAL_BREAKER: 2,
    STEAL_PROPERTY: 3,
    SWAP_PROPERTY: 3,
    DEBT_COLLECTOR: 3,
    BIRTHDAY: 3,
    NOPE: 3,
    DOUBLE_THE_RENT: 2,
    HOUSE: 3,
    HOTEL: 2,
    SUPER_RENT: 3,
    RENT_BLUE_GREEN: 2,
    RENT_ORANGE_PURPLE: 2,
    RENT_BLACK_PINK: 2,
    RENT_YELLOW_ORANGE: 2,
    RENT_BROWN_CYAN: 2,
};

const DECKS = {
    cash,
    properties,
    wildProperties,
    actions,
    standard: combineDecks(properties, wildProperties, cash, actions),

    // The old CardManager scenarios, with their old card order.
    default: combineDecks(properties, cash),
    cashOnly: cash,
    propertyOnly: properties,
    propertyCash: combineDecks(cash, properties),
    propertyPlusWild: combineDecks(properties, wildProperties),
    propertyWildCashAction: combineDecks(properties, wildProperties, cash, actions),
};

module.exports = {
    DECKS,
};
