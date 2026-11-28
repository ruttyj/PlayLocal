const { assert } = require('chai');
const { Stage } = require('../../src/protocol/stages');
const { Phase, currentPhase } = require('../../src/rules/phases');
const { buildTestGame } = require('./buildTestGame');
const { keysIn, turnOf } = require('./readState');

describe('buildTestGame', () => {
    it('starts a two-player game on player 1, before the draw, with empty hands', () => {
        const game = buildTestGame({ deck: { CASH_1: 3 } });
        const state = game.getStateForTests();

        assert.equal(state.status.stage, Stage.PLAYING);
        assert.deepEqual(state.players.ids(), [1, 2]);
        assert.equal(turnOf(game).playerId, 1);
        assert.equal(currentPhase(state), Phase.DRAW);
        assert.deepEqual(keysIn(game, 'hand:1'), []);
        assert.deepEqual(keysIn(game, 'hand:2'), []);
    });

    it('places hands and banks by card key', () => {
        const game = buildTestGame({
            players: 3,
            hands: { 1: ['BIRTHDAY', 'NOPE'], 2: ['NOPE', 'NOPE'] },
            banks: { 2: ['CASH_2'] },
        });

        assert.deepEqual(keysIn(game, 'hand:1'), ['BIRTHDAY', 'NOPE']);
        assert.deepEqual(keysIn(game, 'hand:2'), ['NOPE', 'NOPE']);
        assert.deepEqual(keysIn(game, 'bank:2'), ['CASH_2']);
        assert.deepEqual(keysIn(game, 'hand:3'), []);
        assert.deepEqual(keysIn(game, 'deck'), []);
    });

    it('leaves the extra deck cards in list order, unshuffled', () => {
        const game = buildTestGame({
            deck: { CASH_1: 2, CASH_5: 1, CASH_2: 1 },
            hands: { 1: ['CASH_1'] },
        });

        assert.deepEqual(keysIn(game, 'deck'), ['CASH_1', 'CASH_1', 'CASH_5', 'CASH_2']);
        assert.deepEqual(keysIn(game, 'hand:1'), ['CASH_1']);
    });

    it('creates one collection per key list, owned by the player', () => {
        const game = buildTestGame({
            collections: {
                1: [['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2'], ['PROPERTY_BLUE_1']],
                2: [['PROPERTY_RED_1']],
            },
        });
        const state = game.getStateForTests();

        assert.deepEqual(state.collections.idsOf(1), [1, 2]);
        assert.deepEqual(state.collections.idsOf(2), [3]);
        assert.deepEqual(keysIn(game, 'collection:1'), ['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2']);
        assert.deepEqual(keysIn(game, 'collection:2'), ['PROPERTY_BLUE_1']);
        assert.deepEqual(keysIn(game, 'collection:3'), ['PROPERTY_RED_1']);
    });

    it('drawn: true starts the turn in the action phase', () => {
        const game = buildTestGame({ drawn: true });

        assert.equal(currentPhase(game.getStateForTests()), Phase.ACTION);
    });

    it('passes settings through', () => {
        const game = buildTestGame({ settings: { actionsPerTurn: 5 } });

        assert.equal(game.getStateForTests().settings.actionsPerTurn, 5);
    });

    it('findCardForTests finds the first card with a key, or null', () => {
        const game = buildTestGame({ hands: { 1: ['NOPE', 'CASH_1', 'NOPE'] } });
        const handIds = game.getStateForTests().zones.cardsIn('hand:1');

        assert.equal(game.findCardForTests('hand:1', 'NOPE'), handIds[0]);
        assert.isNull(game.findCardForTests('hand:1', 'BIRTHDAY'));
        assert.isNull(game.findCardForTests('hand:2', 'NOPE'));
    });
});
