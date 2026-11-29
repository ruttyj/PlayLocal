// A tiny Climb player for tests: given a seat's MatchUpdate, the command it would send next, or
// null when it isn't that seat's turn. It plays the top of its stock when it fits (that's how
// you win), else a fitting card from its hand, else ends its turn.

/** Whether the card view fits the build pile, which needs `needed`. */
function fits(card, definitions, needed) {
    const definition = definitions[card.key];
    const isWild = (definition.tags ?? []).includes('wild');
    return isWild || definition.number === needed;
}

export function nextClimbCommand(update) {
    if (update.legalActions.length === 0) {
        return null;
    }

    const { view, seat } = update;
    const needed = view.neededNumber;
    const stockTop = view.zones[`stock:${seat}`].top;
    if (stockTop && fits(stockTop, view.definitions, needed)) {
        return { type: 'play', cardId: stockTop.id };
    }

    for (const card of view.zones[`hand:${seat}`].cards) {
        if (fits(card, view.definitions, needed)) {
            return { type: 'play', cardId: card.id };
        }
    }
    return { type: 'endTurn' };
}
