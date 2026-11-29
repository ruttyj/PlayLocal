import { assert } from 'chai';
import { Command } from '../../src/protocol/commands.js';
import { Errors } from '../../src/protocol/errors.js';
import { Event } from '../../src/protocol/events.js';
import { EventLog } from '@play/core';
import { Phase, currentPhase } from '../../src/rules/phases.js';
import { openRequest } from '../../src/rules/requests.js';
import { RequestKind, RequestStatus } from '../../src/state/Request.js';
import { buildTestGame } from '../helpers/buildTestGame.js';
import { expectOk, expectError } from '../helpers/expectResult.js';
import { keysIn, turnOf } from '../helpers/readState.js';
import { requestOpenedFor, sayNo, requestStatus } from '../helpers/requests.js';

const phaseOf = (game) => {
    return currentPhase(game.getStateForTests());
};

// Player 1 has played a Debt Call on player 2. Returns { game, requestId }.
const debtCallGame = (layout) => {
    const game = buildTestGame({ ...layout, drawn: true });
    const cardId = game.findCardForTests('hand:1', 'DEBT_CALL');
    const played = expectOk(game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId, targetPlayerId: 2 }));
    return { game, requestId: requestOpenedFor(played, 2) };
};

const sayNoCommand = (game, playerId, requestId, key = 'NOPE') => {
    const cardId = game.findCardForTests(`hand:${playerId}`, key);
    return game.dispatch({ type: Command.SAY_NO, playerId, requestId, cardId });
};

const giveIn = (game, playerId, requestId) => {
    return game.dispatch({ type: Command.GIVE_IN, playerId, requestId });
};

describe('sayNo', () => {
    it('plays the "No" to the active pile and passes the answer to the author', () => {
        const { game, requestId } = debtCallGame({
            hands: { 1: ['DEBT_CALL'], 2: ['NOPE'] },
        });
        const nopeId = game.findCardForTests('hand:2', 'NOPE');

        const result = expectOk(sayNoCommand(game, 2, requestId));

        assert.deepEqual(result.events, [
            { type: Event.CARD_MOVED, cardId: nopeId, from: 'hand:2', to: 'active' },
            { type: Event.REQUEST_CHANGED, requestId, status: RequestStatus.OPEN, noChain: [2] },
        ]);
        assert.equal(game.getStateForTests().requests.get(requestId).whoMustRespond(), 1);
        assert.equal(phaseOf(game), Phase.RESPONSES);
    });

    it('doesn\'t use an action, even for the author', () => {
        const { game, requestId } = debtCallGame({
            hands: { 1: ['DEBT_CALL', 'NOPE'], 2: ['NOPE'] },
        });

        sayNo(game, 2, requestId);
        sayNo(game, 1, requestId);

        assert.equal(turnOf(game).actionsUsed, 1);
        assert.deepEqual(keysIn(game, 'active'), ['DEBT_CALL', 'NOPE', 'NOPE']);
    });

    it('only from whoever must answer', () => {
        const { game, requestId } = debtCallGame({
            hands: { 1: ['DEBT_CALL', 'NOPE'], 2: ['NOPE', 'NOPE'] },
        });

        expectError(sayNoCommand(game, 1, requestId), Errors.NOT_YOUR_RESPONSE);
        sayNo(game, 2, requestId);
        expectError(sayNoCommand(game, 2, requestId), Errors.NOT_YOUR_RESPONSE);
    });

    it('needs a "No" card from the player\'s own hand', () => {
        const { game, requestId } = debtCallGame({
            hands: { 1: ['DEBT_CALL', 'NOPE'], 2: ['CASH_1'] },
        });
        const authorsNope = game.findCardForTests('hand:1', 'NOPE');

        expectError(sayNoCommand(game, 2, requestId, 'CASH_1'), Errors.CARD_CANT_DO_THAT);
        expectError(
            game.dispatch({ type: Command.SAY_NO, playerId: 2, requestId, cardId: authorsNope }),
            Errors.CARD_NOT_THERE,
        );
    });

    it('refuses a request that doesn\'t exist or isn\'t open', () => {
        const { game, requestId } = debtCallGame({
            hands: { 1: ['DEBT_CALL'], 2: ['NOPE'] },
        });

        expectError(sayNoCommand(game, 2, 99), Errors.BAD_TARGET);

        expectOk(game.dispatch({ type: Command.PAY, playerId: 2, requestId, cardIds: [] }));
        expectError(sayNoCommand(game, 2, requestId), Errors.REQUEST_NOT_OPEN);
    });

    // Every request card today is contestable; piece 8's kinds may not be.
    it('refuses a request that can\'t be contested', () => {
        const game = buildTestGame({ hands: { 2: ['NOPE'] }, drawn: true });
        const request = openRequest(game.getStateForTests(), {
            kind: RequestKind.PAY_VALUE,
            authorId: 1,
            targetId: 2,
            sourceCardId: null,
            payload: { amount: 1 },
            contestable: false,
        }, new EventLog());

        expectError(sayNoCommand(game, 2, request.id), Errors.NOT_CONTESTABLE);
    });
});

describe('giveIn', () => {
    it('the author giving in to a "No" cancels the request', () => {
        const { game, requestId } = debtCallGame({
            hands: { 1: ['DEBT_CALL'], 2: ['NOPE'] },
            banks: { 2: ['CASH_5'] },
        });
        sayNo(game, 2, requestId);

        const result = expectOk(giveIn(game, 1, requestId));

        assert.deepEqual(result.events, [
            { type: Event.REQUEST_CHANGED, requestId, status: RequestStatus.CANCELLED, noChain: [2] },
            { type: Event.PHASE_CHANGED, playerId: 1, phase: Phase.ACTION },
        ]);
        assert.deepEqual(keysIn(game, 'bank:2'), ['CASH_5']);
    });

    it('the target of a payment answers with pay instead', () => {
        const { game, requestId } = debtCallGame({ hands: { 1: ['DEBT_CALL'] } });

        expectError(giveIn(game, 2, requestId), Errors.BAD_COMMAND);
        assert.equal(requestStatus(game, requestId), RequestStatus.OPEN);
    });

    it('only from whoever must answer', () => {
        const { game, requestId } = debtCallGame({ hands: { 1: ['DEBT_CALL'] } });

        expectError(giveIn(game, 1, requestId), Errors.NOT_YOUR_RESPONSE);
    });

    it('after two "No"s the target answers again, and pays', () => {
        const { game, requestId } = debtCallGame({
            hands: { 1: ['DEBT_CALL', 'NOPE'], 2: ['NOPE'] },
            banks: { 2: ['CASH_5'] },
        });
        sayNo(game, 2, requestId);
        sayNo(game, 1, requestId);

        expectError(giveIn(game, 1, requestId), Errors.NOT_YOUR_RESPONSE);
        const cashId = game.findCardForTests('bank:2', 'CASH_5');
        expectOk(game.dispatch({ type: Command.PAY, playerId: 2, requestId, cardIds: [cashId] }));

        assert.equal(requestStatus(game, requestId), RequestStatus.CLOSED);
        assert.deepEqual(keysIn(game, 'bank:1'), ['CASH_5']);
    });
});
