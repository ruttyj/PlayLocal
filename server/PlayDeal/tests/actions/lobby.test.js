const { assert } = require('chai');
const PlayDealGame = require('../../src/PlayDealGame');
const { DECKS } = require('../../src/cards/decks');
const { Command } = require('../../src/protocol/commands');
const { Errors } = require('../../src/protocol/errors');
const { Event } = require('../../src/protocol/events');
const { Stage } = require('../../src/protocol/stages');
const { Phase, currentPhase } = require('../../src/rules/phases');
const { expectOk, expectError, eventsOfType } = require('../helpers/expectResult');
const { cardsIn, turnOf } = require('../helpers/readState');

const range = (from, to) => {
    const numbers = [];
    for (let number = from; number <= to; number += 1) {
        numbers.push(number);
    }
    return numbers;
};

const joinPlayers = (game, playerCount) => {
    for (let joined = 0; joined < playerCount; joined += 1) {
        expectOk(game.dispatch({ type: Command.JOIN_GAME }));
    }
};

// A cash-only game (20 cards) with two players, started with the given constructor options.
const startCashGame = (options = {}) => {
    const game = new PlayDealGame({ seed: 'test', deckList: DECKS.cashOnly, ...options });
    joinPlayers(game, 2);
    expectOk(game.dispatch({ type: Command.START_GAME }));
    return game;
};

describe('joinGame', () => {
    it('gives out player ids in join order and reports them', () => {
        const game = new PlayDealGame({ seed: 'test' });

        const first = expectOk(game.dispatch({ type: Command.JOIN_GAME }));
        const second = expectOk(game.dispatch({ type: Command.JOIN_GAME }));

        assert.deepEqual(first.events, [{ type: Event.PLAYER_JOINED, playerId: 1 }]);
        assert.deepEqual(second.events, [{ type: Event.PLAYER_JOINED, playerId: 2 }]);
    });

    it('gives each player an empty hand and bank', () => {
        const game = new PlayDealGame({ seed: 'test' });
        joinPlayers(game, 1);

        assert.deepEqual(cardsIn(game, 'hand:1'), []);
        assert.deepEqual(cardsIn(game, 'bank:1'), []);
    });

    it('is refused once the game has started', () => {
        const game = startCashGame();

        expectError(game.dispatch({ type: Command.JOIN_GAME }), Errors.GAME_ALREADY_STARTED);
    });
});

describe('startGame', () => {
    it('needs the minimum number of players', () => {
        const game = new PlayDealGame({ seed: 'test', settings: { minPlayers: 3 } });
        joinPlayers(game, 2);

        expectError(game.dispatch({ type: Command.START_GAME }), Errors.NOT_ENOUGH_PLAYERS);
        assert.equal(game.getStateForTests().status.stage, Stage.LOBBY);
    });

    it('can only happen once', () => {
        const game = startCashGame();

        expectError(game.dispatch({ type: Command.START_GAME }), Errors.GAME_ALREADY_STARTED);
    });

    it("starts player 1's turn in the draw phase", () => {
        const game = new PlayDealGame({ seed: 'test', deckList: DECKS.cashOnly });
        joinPlayers(game, 2);

        const result = expectOk(game.dispatch({ type: Command.START_GAME }));

        assert.deepEqual(eventsOfType(result, Event.GAME_STARTED), [{ type: Event.GAME_STARTED, playerIds: [1, 2] }]);
        assert.deepEqual(eventsOfType(result, Event.TURN_STARTED), [{ type: Event.TURN_STARTED, playerId: 1 }]);
        assert.deepEqual(eventsOfType(result, Event.PHASE_CHANGED), [
            { type: Event.PHASE_CHANGED, playerId: 1, phase: Phase.DRAW },
        ]);
        assert.equal(game.getStateForTests().status.stage, Stage.PLAYING);
        assert.deepEqual(turnOf(game), { playerId: 1, hasDrawn: false, actionsUsed: 0, wantsToEnd: false });
    });

    it('turn commands are refused before the game starts', () => {
        const game = new PlayDealGame({ seed: 'test' });
        joinPlayers(game, 2);

        expectError(game.dispatch({ type: Command.DRAW_CARDS, playerId: 1 }), Errors.GAME_NOT_STARTED);
        expectError(game.dispatch({ type: Command.END_TURN, playerId: 1 }), Errors.GAME_NOT_STARTED);
    });

    // Ported from the legacy "Game Start" test. The shuffle is new, so the exact ids differ.
    it('deals 5 cards to each player from a shuffled deck', () => {
        const game = startCashGame();

        assert.lengthOf(cardsIn(game, 'hand:1'), 5);
        assert.lengthOf(cardsIn(game, 'hand:2'), 5);
        assert.lengthOf(cardsIn(game, 'deck'), 10);
        assert.notDeepEqual(cardsIn(game, 'deck'), range(1, 10));
    });

    it('shuffles the same way for the same seed, and differently for another', () => {
        const first = startCashGame();
        const again = startCashGame();
        const other = startCashGame({ seed: 'other' });

        assert.deepEqual(cardsIn(again, 'hand:1'), cardsIn(first, 'hand:1'));
        assert.deepEqual(cardsIn(again, 'deck'), cardsIn(first, 'deck'));
        assert.notDeepEqual(cardsIn(other, 'deck'), cardsIn(first, 'deck'));
    });

    it('deals one card at a time from the top, in turn order', () => {
        const game = startCashGame({ shuffle: false });

        // The deck is ids 1-20 with 20 on top.
        assert.deepEqual(cardsIn(game, 'hand:1'), [20, 18, 16, 14, 12]);
        assert.deepEqual(cardsIn(game, 'hand:2'), [19, 17, 15, 13, 11]);
        assert.deepEqual(cardsIn(game, 'deck'), range(1, 10));
    });

    it('dealOnStart: false leaves every card in the deck', () => {
        const game = startCashGame({ dealOnStart: false, shuffle: false });

        assert.deepEqual(cardsIn(game, 'hand:1'), []);
        assert.deepEqual(cardsIn(game, 'deck'), range(1, 20));
        assert.equal(currentPhase(game.getStateForTests()), Phase.DRAW);
    });
});
