const { assert } = require('chai');
const { Command } = require('../../src/protocol/commands');
const { Errors } = require('../../src/protocol/errors');
const { Phase } = require('../../src/rules/phases');
const { RequestStatus } = require('../../src/state/Request');
const { buildTestGame } = require('../helpers/buildTestGame');
const { expectOk, expectError } = require('../helpers/expectResult');
const { requestOpenedFor, sayNo, requestStatus } = require('../helpers/requests');

// Z1, ported from the legacy "Tripple Contest Happy Birthday" (tests/legacy/3_Request.test.js).
// The final checks read what the players see (getView), as a client would.

const keysOf = (cards) => {
    return cards.map(card => card.key);
};

const requestInView = (view, requestId) => {
    return view.requests.find(request => request.id === requestId);
};
describe('Scenario: three "No"s on a birthday', () => {
    it('Three "No"s cancel the birthday request', () => {
        const game = buildTestGame({
            players: 3,
            hands: { 1: ['BIRTHDAY', 'NOPE', 'CASH_2'], 2: ['NOPE', 'NOPE'], 3: ['CASH_2'] },
            banks: { 2: ['CASH_2'] },
            drawn: true,
        });
        const birthday = game.findCardForTests('hand:1', 'BIRTHDAY');

        const played = expectOk(game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId: birthday }));
        const toPlayer2 = requestOpenedFor(played, 2);
        const toPlayer3 = requestOpenedFor(played, 3);

        // Only the target answers a request.
        expectError(
            game.dispatch({ type: Command.PAY, playerId: 2, requestId: toPlayer3, cardIds: [] }),
            Errors.NOT_YOUR_RESPONSE,
        );

        // Player 3 has nothing on the table (cash in hand doesn't count), so paying nothing
        // settles their request.
        expectOk(game.dispatch({ type: Command.PAY, playerId: 3, requestId: toPlayer3, cardIds: [] }));
        assert.equal(requestStatus(game, toPlayer3), RequestStatus.CLOSED);

        sayNo(game, 2, toPlayer2);
        sayNo(game, 1, toPlayer2);
        sayNo(game, 2, toPlayer2);
        expectOk(game.dispatch({ type: Command.GIVE_IN, playerId: 1, requestId: toPlayer2 }));

        const view = game.getView(1);
        assert.equal(requestInView(view, toPlayer2).status, RequestStatus.CANCELLED);
        assert.deepEqual(keysOf(view.players[1].bank), ['CASH_2']);
        assert.deepEqual(keysOf(game.getView(3).hand), ['CASH_2']);
        assert.deepEqual(keysOf(view.active), ['BIRTHDAY', 'NOPE', 'NOPE', 'NOPE']);
        assert.equal(view.turn.actionsUsed, 1, '"No"s are free');
        assert.equal(view.turn.phase, Phase.ACTION);
    });

    it('a fourth "No" means the target pays after all', () => {
        const game = buildTestGame({
            hands: { 1: ['BIRTHDAY', 'NOPE', 'NOPE'], 2: ['NOPE', 'NOPE'] },
            banks: { 2: ['CASH_2'] },
            drawn: true,
        });
        const birthday = game.findCardForTests('hand:1', 'BIRTHDAY');
        const played = expectOk(game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId: birthday }));
        const requestId = requestOpenedFor(played, 2);

        sayNo(game, 2, requestId);
        sayNo(game, 1, requestId);
        sayNo(game, 2, requestId);
        sayNo(game, 1, requestId);
        const cash = game.findCardForTests('bank:2', 'CASH_2');
        expectOk(game.dispatch({ type: Command.PAY, playerId: 2, requestId, cardIds: [cash] }));

        const view = game.getView(1);
        assert.equal(requestInView(view, requestId).status, RequestStatus.CLOSED);
        assert.deepEqual(keysOf(view.players[0].bank), ['CASH_2']);
        assert.equal(view.turn.phase, Phase.ACTION);
    });
});
