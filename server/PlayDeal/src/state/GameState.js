const RandomNumberGen = require('../utils/RandomNumberGen');
const { CARD_DEFINITIONS } = require('../cards/definitions');
const { Stage } = require('../protocol/stages');
const EventLog = require('../rules/EventLog');
const CardStore = require('./CardStore');
const ZoneStore = require('./ZoneStore');
const PlayerStore = require('./PlayerStore');
const CollectionStore = require('./CollectionStore');
const RequestStore = require('./RequestStore');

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

// Zones every game has from the start. Player and collection zones are added as they appear.
const SHARED_ZONE_IDS = ['deck', 'active', 'discard'];

class GameState {
    // settings and setup override DEFAULT_SETTINGS and DEFAULT_SETUP key by key.
    // A missing seed gives a random game.
    constructor({ seed, deckList, settings, setup } = {}) {
        this.settings = { ...DEFAULT_SETTINGS, ...settings };
        this.setup = { ...DEFAULT_SETUP, ...setup };
        this.rng = new RandomNumberGen(seed);
        this.cards = new CardStore(CARD_DEFINITIONS, deckList);
        this.zones = new ZoneStore();
        this.players = new PlayerStore();
        this.collections = new CollectionStore();
        this.turn = null; // { playerId, hasDrawn, actionsUsed, wantsToEnd } once playing
        this.requests = new RequestStore();
        this.status = { stage: Stage.LOBBY, winnerId: null };

        addSharedZones(this.zones);
        putEveryCardInDeck(this.cards, this.zones);
    }
}

const addSharedZones = (zones) => {
    for (const zoneId of SHARED_ZONE_IDS) {
        zones.addZone(zoneId);
    }
};

// Every card must be in exactly one zone (A3), so cards start in the deck, unshuffled,
// in id order: the last card in the deck list ends up on top. Setting up the state isn't
// a command, so the cardMoved events are dropped.
const putEveryCardInDeck = (cards, zones) => {
    const setupEvents = new EventLog();
    for (const cardId of cards.ids()) {
        zones.move(cardId, 'deck', setupEvents);
    }
};

module.exports = GameState;
module.exports.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
module.exports.DEFAULT_SETUP = DEFAULT_SETUP;
