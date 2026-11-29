import { RandomNumberGen, EventLog, ZoneStore, PlayerStore, CardStore, RequestStore } from '@play/core';
import { CARD_DEFINITIONS } from '../cards/definitions.js';
import { Stage } from '../protocol/stages.js';
import { createCard } from './Card.js';
import CollectionStore from './CollectionStore.js';
import { createRequest } from './Request.js';
import { zoneLayout } from './zones.js';

// Everything a game knows, nothing it does (A2). Rules receive this as an argument;
// nothing in here holds a game reference.
const DEFAULT_SETTINGS = {
    minPlayers: 2,
    startingHandSize: 5,
    cardsDrawnPerTurn: 2,
    cardsDrawnWithEmptyHand: 5, // drawn instead by a player who starts their turn with no cards
    actionsPerTurn: 3,
    maxHandSize: 7,
    setsToWin: 3,
};

// How the game is set up, as opposed to the rules it is played by. Tests turn both off so the
// table they describe stays exactly as built: no opening deal, and the deck keeps its list order
// (at the start and whenever it is refilled from the played piles).
const DEFAULT_SETUP = {
    dealOnStart: true,
    shuffle: true,
};

class GameState {
    // settings and setup override DEFAULT_SETTINGS and DEFAULT_SETUP key by key.
    // rng: the seeded RandomNumberGen all randomness comes from (GameRuntime hands one to
    // setup). Without it one is made from seed, and a missing seed gives a random game.
    constructor({ seed, rng, deckList, settings, setup } = {}) {
        this.settings = { ...DEFAULT_SETTINGS, ...settings };
        this.setup = { ...DEFAULT_SETUP, ...setup };
        this.rng = rng || new RandomNumberGen(seed);
        this.cards = new CardStore(CARD_DEFINITIONS, deckList, createCard);
        this.zones = new ZoneStore();
        this.players = new PlayerStore();
        this.collections = new CollectionStore();
        this.turn = null; // { playerId, hasDrawn, actionsUsed, wantsToEnd } once playing
        this.requests = new RequestStore(createRequest);
        this.status = { stage: Stage.LOBBY, winnerId: null };

        zoneLayout.addSharedZones(this.zones);
        putEveryCardInDeck(this.cards, this.zones);
    }
}

// Every card must be in exactly one zone (A3), so cards start in the deck, unshuffled,
// in id order: the last card in the deck list ends up on top. Setting up the state isn't
// a command, so the cardMoved events are dropped.
const putEveryCardInDeck = (cards, zones) => {
    const setupEvents = new EventLog();
    for (const cardId of cards.ids()) {
        zones.move(cardId, 'deck', setupEvents);
    }
};

export default GameState;
export { DEFAULT_SETTINGS, DEFAULT_SETUP };
