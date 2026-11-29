import { assert } from 'chai';
import { Command } from '../../src/protocol/commands.js';
import { Phase, currentPhase } from '../../src/rules/phases.js';
import { RequestStatus } from '../../src/state/Request.js';
import { buildTestGame } from '../helpers/buildTestGame.js';
import { expectOk } from '../helpers/expectResult.js';
import { keysIn, turnOf } from '../helpers/readState.js';
import { requestOpenedFor, requestStatus } from '../helpers/requests.js';

const phaseOf = (game) => {
    return currentPhase(game.getStateForTests());
};

const payFromBank = (game, playerId, requestId, keys) => {
    const cardIds = keys.map(key => game.findCardForTests(`bank:${playerId}`, key));
    return expectOk(game.dispatch({ type: Command.PAY, playerId, requestId, cardIds }));
};

describe('Scenario: payments', () => {
    // Ported from the legacy test that accepted an everyone-pays-2 request
    // (tests/legacy/3_Request.test.js) and the legacy "Should collect all payment paid in cash
    // before turn end" (2_Game.test.js), whose second half was never finished.
    it('everyone pays the Block Party in cash, then the turn can end', () => {
        const game = buildTestGame({
            players: 3,
            hands: { 1: ['BLOCK_PARTY'] },
            banks: { 2: ['CASH_2'], 3: ['CASH_2'] },
            deck: { CASH_1: 10 },
            drawn: true,
        });
        const blockParty = game.findCardForTests('hand:1', 'BLOCK_PARTY');

        const played = expectOk(game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId: blockParty }));
        const toPlayer2 = requestOpenedFor(played, 2);
        const toPlayer3 = requestOpenedFor(played, 3);
        assert.equal(phaseOf(game), Phase.RESPONSES);

        payFromBank(game, 2, toPlayer2, ['CASH_2']);
        assert.equal(phaseOf(game), Phase.RESPONSES, 'player 3 still owes');
        payFromBank(game, 3, toPlayer3, ['CASH_2']);

        assert.equal(requestStatus(game, toPlayer2), RequestStatus.CLOSED);
        assert.equal(requestStatus(game, toPlayer3), RequestStatus.CLOSED);
        assert.deepEqual(keysIn(game, 'bank:1'), ['CASH_2', 'CASH_2']);
        assert.equal(phaseOf(game), Phase.ACTION);

        expectOk(game.dispatch({ type: Command.END_TURN, playerId: 1 }));
        assert.equal(turnOf(game).playerId, 2);
    });

    it('double rent paid partly in property, which the author places before ending the turn', () => {
        const game = buildTestGame({
            hands: { 1: ['RENT_BLUE_GREEN', 'RENT_HIKE'] },
            collections: {
                1: [['PROPERTY_BLUE_1']],
                2: [['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2', 'PROPERTY_GREEN_3']],
            },
            banks: { 2: ['CASH_2', 'CASH_1'] },
            deck: { CASH_1: 10 },
            drawn: true,
        });
        const rent = game.findCardForTests('hand:1', 'RENT_BLUE_GREEN');
        const double = game.findCardForTests('hand:1', 'RENT_HIKE');

        // One blue card: rent 3, doubled to 6.
        const played = expectOk(game.dispatch({
            type: Command.PLAY_ACTION, playerId: 1, cardId: rent, augmentCardIds: [double], collectionId: 1,
        }));
        const requestId = requestOpenedFor(played, 2);
        assert.equal(turnOf(game).actionsUsed, 2);

        // Player 2 pays 6 with a green card (4) and 2 cash, breaking their green set.
        const green = game.findCardForTests('collection:2', 'PROPERTY_GREEN_1');
        const cash = game.findCardForTests('bank:2', 'CASH_2');
        expectOk(game.dispatch({ type: Command.PAY, playerId: 2, requestId, cardIds: [green, cash] }));

        assert.deepEqual(keysIn(game, 'bank:1'), ['CASH_2']);
        assert.deepEqual(keysIn(game, `pending:${requestId}`), ['PROPERTY_GREEN_1']);
        assert.deepEqual(keysIn(game, 'collection:2'), ['PROPERTY_GREEN_2', 'PROPERTY_GREEN_3']);
        assert.equal(phaseOf(game), Phase.RESPONSES);

        expectOk(game.dispatch({ type: Command.PLACE_PROPERTY, playerId: 1, requestId, cardId: green }));

        assert.equal(requestStatus(game, requestId), RequestStatus.CLOSED);
        assert.equal(game.getStateForTests().collections.idsOf(1).length, 2);
        assert.equal(phaseOf(game), Phase.ACTION);

        expectOk(game.dispatch({ type: Command.END_TURN, playerId: 1 }));
        assert.equal(turnOf(game).playerId, 2);
    });
});
