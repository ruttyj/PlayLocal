// A scripted PlaySkip player that, like a real client, sees only its own view and
// legalActions. It plays the first card that fits a build pile, in this order: the top of its
// stock, the tops of its discard piles, its hand. Special cards are saved for last. When nothing fits
// it discards its highest hand card, spreading discards over the four piles, or ends the turn
// when its hand is empty.

const DISCARD_PILE_COUNT = 4;

// --- Choosing ---------------------------------------------------------

// The number a card counts as when played: its own number, or null for a special card.
const numberOf = (view, card) => {
    const definition = view.definitions[card.key];
    if (definition.number === undefined) {
        return null;
    }
    return definition.number;
};

// The cards the bot may play, stock first: [{ id, key }, ...].
const playableCards = (view) => {
    const { viewerId, zones } = view;
    const cards = [];

    const stockTop = zones[`stock:${viewerId}`].top;
    if (stockTop !== null) {
        cards.push(stockTop);
    }
    for (let pile = 1; pile <= DISCARD_PILE_COUNT; pile += 1) {
        const discardCards = zones[`discard:${viewerId}:${pile}`].cards;
        if (discardCards.length > 0) {
            cards.push(discardCards[discardCards.length - 1]);
        }
    }
    cards.push(...zones[`hand:${viewerId}`].cards);
    return cards;
};

// Whether the card goes on the build pile: a number when it is the one needed, ×, ÷ and ×÷ when the
// pile isn't empty, and any other card always.
const fitsPile = (view, card, pile) => {
    const number = numberOf(view, card);
    if (number !== null) {
        return number === pile.needs;
    }
    const { operation } = view.definitions[card.key];
    const needsCards = ['TIMES', 'DIVIDE', 'TIMES_OR_DIVIDE'].includes(operation);
    return !needsCards || pile.value > 0;
};

// The first build pile the card fits, as the view shows it, or null.
const buildPileFor = (view, card) => {
    for (const pile of view.buildPiles) {
        if (fitsPile(view, card, pile)) {
            return pile;
        }
    }
    return null;
};

// For each card with a choice, how the bot plays it: on from an even number and back from an odd one,
// so that matches have both.
const CHOICES = {
    PLUS_OR_MINUS: { onEven: 'PLUS', onOdd: 'MINUS' },
    TIMES_OR_DIVIDE: { onEven: 'TIMES', onOdd: 'DIVIDE' },
};

// { cardId, buildPile } to play the card on the pile, with an operation for a card with a choice.
const playOnto = (view, card, { buildPile, value }) => {
    const play = { cardId: card.id, buildPile };
    const choice = CHOICES[view.definitions[card.key].operation];
    if (choice) {
        play.operation = value % 2 === 0 ? choice.onEven : choice.onOdd;
    }
    return play;
};

// The bot's next play (see playOnto), or null when nothing fits. Numbers go before special cards,
// keeping the stock-first order within each.
const choosePlay = (view) => {
    const cards = playableCards(view);
    const numbersFirst = [
        ...cards.filter(card => numberOf(view, card) !== null),
        ...cards.filter(card => numberOf(view, card) === null),
    ];

    for (const card of numbersFirst) {
        const pile = buildPileFor(view, card);
        if (pile !== null) {
            return playOnto(view, card, pile);
        }
    }
    return null;
};

// How much the bot would rather discard a card: its number, and 0 for a special card, which it keeps.
const discardRank = (view, card) => {
    const number = numberOf(view, card);
    if (number === null) {
        return 0;
    }
    return number;
};

// The hand card the bot would most rather discard.
const chooseDiscard = (view) => {
    let best = null;
    for (const card of view.zones[`hand:${view.viewerId}`].cards) {
        if (best === null || discardRank(view, card) > discardRank(view, best)) {
            best = card;
        }
    }
    return best;
};

// --- Playing ----------------------------------------------------------

// Sends one command for the player. Throws if it is refused: the bot only sends what its view
// and legalActions say it may, so a refusal is a bug in the game.
const sendBotCommand = (runtime, playerId, command) => {
    const result = runtime.dispatch({ ...command, playerId });
    if (!result.ok) {
        throw new Error(`Bot command refused: ${JSON.stringify(command)} -> ${result.error.message}`);
    }
};

// Plays cards onto the build piles until nothing fits or the match ends. Returns how many.
const playWhatFits = (runtime, playerId) => {
    let played = 0;
    while (runtime.outcome() === null && runtime.legalActions(playerId).includes('playCard')) {
        const play = choosePlay(runtime.view(playerId));
        if (play === null) {
            throw new Error('legalActions offered playCard, but nothing in the view fits');
        }
        sendBotCommand(runtime, playerId, { type: 'playCard', ...play });
        played += 1;
    }
    return played;
};

// Ends the turn: discards when holding cards, else ends it with an empty hand.
const finishBotTurn = (runtime, playerId, turnNumber) => {
    if (!runtime.legalActions(playerId).includes('discard')) {
        sendBotCommand(runtime, playerId, { type: 'endTurn' });
        return;
    }

    const card = chooseDiscard(runtime.view(playerId));
    const discardPile = (turnNumber % DISCARD_PILE_COUNT) + 1;
    sendBotCommand(runtime, playerId, { type: 'discard', cardId: card.id, discardPile });
};

// Plays one whole turn for the player whose turn it is. Returns how many commands it sent.
const playBotTurn = (runtime, turnNumber) => {
    const playerId = runtime.view(1).turn.playerId;

    const played = playWhatFits(runtime, playerId);
    if (runtime.outcome() !== null) {
        return played;
    }
    finishBotTurn(runtime, playerId, turnNumber);
    return played + 1;
};

// Plays bot turns until the match ends. Returns { turns, commands }. Throws after maxTurns, so
// a match that never ends fails its test instead of hanging.
const playBotGame = (runtime, maxTurns = 5000) => {
    let commands = 0;
    for (let turns = 0; turns < maxTurns; turns += 1) {
        if (runtime.outcome() !== null) {
            return { turns, commands };
        }
        commands += playBotTurn(runtime, turns);
    }
    throw new Error(`The match didn't end within ${maxTurns} turns`);
};

export { playBotTurn, playBotGame };
