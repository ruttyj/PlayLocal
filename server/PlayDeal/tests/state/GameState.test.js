const { assert } = require('chai');
const GameState = require('../../src/state/GameState');
const { DEFAULT_SETTINGS } = require('../../src/state/GameState');
const { DECKS } = require('../../src/cards/decks');

describe('GameState', () => {
    it('deals and shuffles by default, and takes setup overrides key by key', () => {
        const byDefault = new GameState({ seed: 'abc', deckList: DECKS.cashOnly });
        const forTests = new GameState({ seed: 'abc', deckList: DECKS.cashOnly, setup: { shuffle: false } });

        assert.deepEqual(byDefault.setup, { dealOnStart: true, shuffle: true });
        assert.deepEqual(forTests.setup, { dealOnStart: true, shuffle: false });
    });

    it('starts in the lobby with no turn, players or collections', () => {
        const state = new GameState({ seed: 'abc', deckList: DECKS.cashOnly });

        assert.deepEqual(state.status, { stage: 'lobby', winnerId: null });
        assert.isNull(state.turn);
        assert.equal(state.players.count(), 0);
        assert.deepEqual(state.collections.idsOf(1), []);
        assert.isFalse(state.requests.hasUnresolved());
    });

    it('uses the default settings when none are given', () => {
        const state = new GameState({ seed: 'abc', deckList: DECKS.cashOnly });

        assert.deepEqual(state.settings, DEFAULT_SETTINGS);
        assert.equal(state.settings.maxHandSize, 7);
    });

    it('overrides only the settings given', () => {
        const state = new GameState({ seed: 'abc', deckList: DECKS.cashOnly, settings: { actionsPerTurn: 5 } });

        assert.equal(state.settings.actionsPerTurn, 5);
        assert.equal(state.settings.maxHandSize, DEFAULT_SETTINGS.maxHandSize);
    });

    it('does not change the shared defaults when overriding', () => {
        new GameState({ seed: 'abc', deckList: DECKS.cashOnly, settings: { minPlayers: 4 } });

        assert.equal(DEFAULT_SETTINGS.minPlayers, 2);
    });

    it('builds the cards from the deck list', () => {
        const state = new GameState({ seed: 'abc', deckList: { CASH_10: 1, CASH_1: 2 } });

        assert.deepEqual(state.cards.ids(), [1, 2, 3]);
        assert.equal(state.cards.get(1).key, 'CASH_10');
    });

    it('puts every card in the deck, in id order, and adds the shared zones', () => {
        const state = new GameState({ seed: 'abc', deckList: DECKS.cashOnly });

        assert.deepEqual(state.zones.cardsIn('deck'), state.cards.ids());
        assert.equal(state.zones.count('active'), 0);
        assert.equal(state.zones.count('discard'), 0);
    });

    it('gives the same random numbers for the same seed', () => {
        const first = new GameState({ seed: 'abc', deckList: DECKS.cashOnly });
        const second = new GameState({ seed: 'abc', deckList: DECKS.cashOnly });

        assert.equal(first.rng.rand(), second.rng.rand());
    });
});
