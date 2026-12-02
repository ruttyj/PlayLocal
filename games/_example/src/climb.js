import {
    defineGame,
    defineActions,
    definePhases,
    error,
    CoreErrors,
    CardStore,
    ZoneStore,
    EventLog,
    makeMove,
} from '@play/core';
import { TOP_NUMBER, CARD_DEFINITIONS, DECK_LIST, createCard, zoneLayout } from './table.js';

// Climb: a tiny Skip-Bo shaped race, here to prove a game other than PlayDeal fits @play/core
// without changing it. Each player has a face-down stock pile with its top card showing. On
// your turn your hand is filled to 3, then you play cards from your hand or the top of your
// stock onto the shared build pile, which must climb 1, 2, ... 6 (a wild counts as the number
// needed). A build pile that reaches 6 is cleared. End your turn when you like. Whoever empties
// their stock pile first wins.
//
// A turn is draw -> play -> done. draw and done are transient: entering draw fills the hand,
// entering done passes the turn on.

const HAND_SIZE = 3;

// --- Deck -------------------------------------------------------------

// Shuffles the cleared build piles back in when the deck runs out.
const refillDeck = (state, events) => {
    for (const cardId of state.zones.cardsIn('spent')) {
        state.zones.move(cardId, 'deck', events);
    }
    state.zones.shuffle('deck', state.rng);
};

// Moves the top card of the deck to the zone. Returns false when there are no cards left at all.
const dealOne = (state, toZoneId, events) => {
    if (state.zones.count('deck') === 0) {
        refillDeck(state, events);
    }

    const cardId = state.zones.topCard('deck');
    if (cardId === null) {
        return false;
    }
    state.zones.move(cardId, toZoneId, events);
    return true;
};

// --- Turns ------------------------------------------------------------

const startTurn = (state, playerId, events) => {
    state.turn = { playerId, hasDrawn: false, isOver: false };
    events.emit('turnStarted', { playerId });
};

const fillHand = (state, events) => {
    const handZoneId = `hand:${state.turn.playerId}`;
    while (state.zones.count(handZoneId) < HAND_SIZE) {
        const dealt = dealOne(state, handZoneId, events);
        if (!dealt) {
            break;
        }
    }
    state.turn.hasDrawn = true;
};

const passTurnOn = (state, events) => {
    const index = state.players.indexOf(state.turn.playerId);
    startTurn(state, state.players[(index + 1) % state.players.length], events);
};

const phases = definePhases({
    phaseOf: (state) => {
        if (state.winnerId !== null) {
            return null;
        }
        if (!state.turn.hasDrawn) {
            return 'draw';
        }
        if (state.turn.isOver) {
            return 'done';
        }
        return 'play';
    },
    turnOf: (state) => state.turn.playerId,
    phases: [
        { name: 'draw', allowedActions: [], onEnter: fillHand },
        { name: 'play', allowedActions: ['play', 'endTurn'] },
        { name: 'done', allowedActions: [], onEnter: passTurnOn },
    ],
});

// --- Guards -----------------------------------------------------------

const isTurnOwner = (state, command) => {
    if (state.turn.playerId !== command.playerId) {
        return error(CoreErrors.NOT_YOUR_TURN, 'It is not your turn');
    }
    return null;
};

// { cardId }: a card in the player's hand, or the top card of their stock pile.
const cardIsPlayable = (state, command) => {
    const isInHand = state.zones.whereIs(command.cardId) === `hand:${command.playerId}`;
    const isTopOfStock = state.zones.topCard(`stock:${command.playerId}`) === command.cardId;
    if (!isInHand && !isTopOfStock) {
        return error(CoreErrors.CARD_NOT_THERE, `Card ${command.cardId} is not in your hand or on top of your stock`);
    }
    return null;
};

const neededNumber = (state) => {
    return state.zones.count('build') + 1;
};

// List after cardIsPlayable, which proves the card exists.
const cardFitsBuild = (state, command) => {
    const card = state.cards.get(command.cardId);
    const needed = neededNumber(state);
    if (!card.hasTag('wild') && card.definition.number !== needed) {
        return error(CoreErrors.CARD_CANT_DO_THAT, `The build pile needs a ${needed}`);
    }
    return null;
};

// --- Actions ----------------------------------------------------------

// A full build pile is set aside face down; wilds forget what they were played as.
const clearBuildIfFull = (state, events) => {
    if (state.zones.count('build') < TOP_NUMBER) {
        return;
    }

    for (const cardId of state.zones.cardsIn('build')) {
        const card = state.cards.get(cardId);
        if (card.hasTag('wild')) {
            card.state.playedAs = null;
        }
        state.zones.move(cardId, 'spent', events);
    }
    events.emit('buildCleared', {});
};

// command: { type: 'play', playerId, cardId }
const playAction = {
    type: 'play',
    guards: [isTurnOwner, phases.guard, cardIsPlayable, cardFitsBuild],
    apply(state, command, events) {
        const card = state.cards.get(command.cardId);
        if (card.hasTag('wild')) {
            card.state.playedAs = neededNumber(state);
        }
        state.zones.move(command.cardId, 'build', events);

        if (state.zones.count(`stock:${command.playerId}`) === 0) {
            state.winnerId = command.playerId;
            return;
        }
        clearBuildIfFull(state, events);
    },
};

// command: { type: 'endTurn', playerId }
const endTurnAction = {
    type: 'endTurn',
    guards: [isTurnOwner, phases.guard],
    apply(state) {
        state.turn.isOver = true;
    },
};

// --- Setup ------------------------------------------------------------

// Each stock pile is dealt one card at a time around the table, face down.
const dealStockPiles = (state, stockSize, events) => {
    for (let round = 0; round < stockSize; round += 1) {
        for (const playerId of state.players) {
            dealOne(state, `stock:${playerId}`, events);
        }
    }
};

// The runtime's first settle enters the draw phase, which fills the first player's hand.
const setup = ({ players, options, rng }) => {
    const state = {
        rng,
        players,
        cards: new CardStore(CARD_DEFINITIONS, DECK_LIST, createCard),
        zones: new ZoneStore(),
        turn: null,
        winnerId: null,
    };
    const setupEvents = new EventLog();

    zoneLayout.addSharedZones(state.zones);
    for (const playerId of players) {
        zoneLayout.addPlayerZones(state.zones, playerId);
    }
    for (const cardId of state.cards.ids()) {
        state.zones.move(cardId, 'deck', setupEvents);
    }
    state.zones.shuffle('deck', rng);
    dealStockPiles(state, options.stockSize, setupEvents);
    startTurn(state, players[0], setupEvents);
    return state;
};

// --- Definition -------------------------------------------------------

// Every zone as the viewer may see it (from the zone layout), plus Climb's own extras.
const view = (state, viewerId) => {
    return {
        viewerId,
        zones: zoneLayout.viewFor(state, viewerId),
        neededNumber: neededNumber(state),
        turn: { ...state.turn, phase: phases.current(state) },
        winnerId: state.winnerId,
        definitions: state.cards.definitionsInPlay(),
    };
};

// --- Legal moves ------------------------------------------------------

// The cards the player may play from, each with the zone it is in: their hand, and the top of
// their stock pile.
const playableCards = (state, playerId) => {
    const handZoneId = `hand:${playerId}`;
    const cards = state.zones.cardsIn(handZoneId).map(cardId => ({ zoneId: handZoneId, cardId }));

    const stockZoneId = `stock:${playerId}`;
    const stockTop = state.zones.topCard(stockZoneId);
    if (stockTop !== null) {
        cards.push({ zoneId: stockZoneId, cardId: stockTop });
    }
    return cards;
};

const fitsBuild = (state, cardId) => {
    const card = state.cards.get(cardId);
    return card.hasTag('wild') || card.definition.number === neededNumber(state);
};

// Each card that fits the build pile (select it, then tap the pile), then ending the turn.
// legalActions is left to its default: the types of these moves.
const legalMoves = (state, playerId) => {
    const isPlayersTurn = state.winnerId === null && state.turn.playerId === playerId;
    if (!isPlayersTurn) {
        return [];
    }

    const moves = [];
    for (const source of playableCards(state, playerId)) {
        if (fitsBuild(state, source.cardId)) {
            moves.push(makeMove({
                command: { type: 'play', playerId, cardId: source.cardId },
                label: 'Play',
                source,
                targets: [{ zoneId: 'build' }],
            }));
        }
    }
    moves.push(makeMove({ command: { type: 'endTurn', playerId }, label: 'End turn' }));
    return moves;
};

const outcome = (state) => {
    if (state.winnerId === null) {
        return null;
    }
    return { winners: [state.winnerId] };
};

// The deck has 42 cards: four players with 5-card stocks and full hands use 32.
const validateOptions = (options) => {
    const { stockSize } = options;
    if (!Number.isInteger(stockSize) || stockSize < 1 || stockSize > 5) {
        return 'stockSize must be a whole number from 1 to 5';
    }
    return null;
};

const climb = defineGame({
    id: 'climb',
    name: 'Climb',
    version: 2,
    minPlayers: 2,
    maxPlayers: 4,
    defaultOptions: { stockSize: 5 },
    validateOptions,
    setup,
    actions: defineActions([playAction, endTurnAction]),
    phases,
    view,
    legalMoves,
    outcome,
    redactEvents: zoneLayout.redactEvents,
});

export { climb, HAND_SIZE };
