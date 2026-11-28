const { assert } = require('chai');
const { Command } = require('../../src/protocol/commands');
const { Errors } = require('../../src/protocol/errors');
const { Event } = require('../../src/protocol/events');
const { Stage } = require('../../src/protocol/stages');
const { Phase, currentPhase } = require('../../src/rules/phases');
const { RequestStatus } = require('../../src/state/Request');
const { buildTestGame } = require('../helpers/buildTestGame');
const { expectOk, expectError } = require('../helpers/expectResult');
const { keysIn } = require('../helpers/readState');
const { requestOpenedFor, sayNo, requestStatus } = require('../helpers/requests');

const phaseOf = (game) => {
    return currentPhase(game.getStateForTests());
};

// Player 1 has played a debt collector (5) on player 2. Returns { game, requestId }.
const debtCollectorGame = (layout) => {
    const game = buildTestGame({
        ...layout,
        hands: { ...layout.hands, 1: ['DEBT_COLLECTOR', ...(layout.hands?.[1] || [])] },
        drawn: true,
    });
    const cardId = game.findCardForTests('hand:1', 'DEBT_COLLECTOR');
    const played = expectOk(game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId, targetPlayerId: 2 }));
    return { game, requestId: requestOpenedFor(played, 2) };
};

// keys: [zoneId, key] pairs naming the cards player 2 pays with.
const payWith = (game, requestId, keys) => {
    const cardIds = keys.map(([zoneId, key]) => game.findCardForTests(zoneId, key));
    return game.dispatch({ type: Command.PAY, playerId: 2, requestId, cardIds });
};

const place = (game, requestId, key, collectionId) => {
    const cardId = game.findCardForTests(`pending:${requestId}`, key);
    return game.dispatch({ type: Command.PLACE_PROPERTY, playerId: 1, requestId, cardId, collectionId });
};

describe('pay', () => {
    it('bank cards go straight to the author\'s bank and the request closes', () => {
        const { game, requestId } = debtCollectorGame({ banks: { 2: ['CASH_3', 'CASH_2', 'CASH_1'] } });
        const cash3 = game.findCardForTests('bank:2', 'CASH_3');
        const cash2 = game.findCardForTests('bank:2', 'CASH_2');

        const result = expectOk(game.dispatch({
            type: Command.PAY, playerId: 2, requestId, cardIds: [cash3, cash2],
        }));

        assert.deepEqual(result.events, [
            { type: Event.CARD_MOVED, cardId: cash3, from: 'bank:2', to: 'bank:1' },
            { type: Event.CARD_MOVED, cardId: cash2, from: 'bank:2', to: 'bank:1' },
            { type: Event.REQUEST_CHANGED, requestId, status: RequestStatus.CLOSED, noChain: [] },
            { type: Event.PHASE_CHANGED, playerId: 1, phase: Phase.ACTION },
        ]);
        assert.deepEqual(keysIn(game, 'bank:2'), ['CASH_1']);
    });

    it('a player with nothing of value pays nothing', () => {
        const { game, requestId } = debtCollectorGame({
            hands: { 2: ['CASH_10'] },
            collections: { 2: [['SUPER_WILD_PROPERTY']] },
        });

        expectOk(payWith(game, requestId, []));

        assert.equal(requestStatus(game, requestId), RequestStatus.CLOSED);
        assert.equal(phaseOf(game), Phase.ACTION);
    });

    it('refuses paying too little, or with a card that isn\'t needed', () => {
        const { game, requestId } = debtCollectorGame({ banks: { 2: ['CASH_4', 'CASH_3', 'CASH_1'] } });

        expectError(payWith(game, requestId, []), Errors.UNDERPAID);
        expectError(payWith(game, requestId, [['bank:2', 'CASH_4']]), Errors.UNDERPAID);
        expectError(payWith(game, requestId, [
            ['bank:2', 'CASH_4'], ['bank:2', 'CASH_3'], ['bank:2', 'CASH_1'],
        ]), Errors.OVERPAID);

        assert.equal(requestStatus(game, requestId), RequestStatus.OPEN);
        assert.deepEqual(keysIn(game, 'bank:2'), ['CASH_4', 'CASH_3', 'CASH_1']);
    });

    it('paying everything is enough when it is less than owed', () => {
        const { game, requestId } = debtCollectorGame({ banks: { 2: ['CASH_2', 'CASH_1'] } });

        expectOk(payWith(game, requestId, [['bank:2', 'CASH_2'], ['bank:2', 'CASH_1']]));

        assert.deepEqual(keysIn(game, 'bank:1'), ['CASH_2', 'CASH_1']);
    });

    it('only with cards from the payer\'s own bank and collections, worth something', () => {
        const { game, requestId } = debtCollectorGame({
            hands: { 1: ['CASH_5'], 2: ['CASH_5'] },
            banks: { 1: ['CASH_5'], 2: ['CASH_1'] },
            collections: { 2: [['SUPER_WILD_PROPERTY', 'PROPERTY_BLUE_1']] },
        });

        expectError(payWith(game, requestId, [['hand:2', 'CASH_5']]), Errors.CARD_NOT_THERE);
        expectError(payWith(game, requestId, [['bank:1', 'CASH_5']]), Errors.CARD_NOT_THERE);
        expectError(payWith(game, requestId, [['collection:1', 'SUPER_WILD_PROPERTY']]), Errors.CARD_CANT_DO_THAT);
    });

    it('refuses a card list that isn\'t a list or repeats a card', () => {
        const { game, requestId } = debtCollectorGame({ banks: { 2: ['CASH_5'] } });
        const cashId = game.findCardForTests('bank:2', 'CASH_5');
        const pay = (cardIds) => {
            return game.dispatch({ type: Command.PAY, playerId: 2, requestId, cardIds });
        };

        expectError(pay(undefined), Errors.BAD_COMMAND);
        expectError(pay(cashId), Errors.BAD_COMMAND);
        expectError(pay([cashId, cashId]), Errors.BAD_COMMAND);
    });

    it('only the target pays, and only when it\'s their answer', () => {
        const { game, requestId } = debtCollectorGame({
            hands: { 2: ['NOPE'] },
            banks: { 1: ['CASH_5'], 2: ['CASH_5'] },
        });
        const authorPays = () => {
            const cardId = game.findCardForTests('bank:1', 'CASH_5');
            return game.dispatch({ type: Command.PAY, playerId: 1, requestId, cardIds: [cardId] });
        };

        expectError(authorPays(), Errors.NOT_YOUR_RESPONSE);

        sayNo(game, 2, requestId);
        expectError(payWith(game, requestId, [['bank:2', 'CASH_5']]), Errors.NOT_YOUR_RESPONSE);
        expectError(authorPays(), Errors.BAD_COMMAND);
    });

    it('refuses a request that is no longer open', () => {
        const { game, requestId } = debtCollectorGame({ banks: { 2: ['CASH_5', 'CASH_5'] } });
        expectOk(payWith(game, requestId, [['bank:2', 'CASH_5']]));

        expectError(payWith(game, requestId, [['bank:2', 'CASH_5']]), Errors.REQUEST_NOT_OPEN);
        expectError(payWith(game, 42, [['bank:2', 'CASH_5']]), Errors.BAD_TARGET);
    });

    it('the turn can\'t end while a request is open', () => {
        const { game } = debtCollectorGame({});

        expectError(game.dispatch({ type: Command.END_TURN, playerId: 1 }), Errors.WRONG_PHASE);
    });
});

describe('pay with property, then placeProperty', () => {
    // The zone holding the first card with this key (collection ids depend on the layout).
    const zoneOfKey = (game, key) => {
        const state = game.getStateForTests();
        for (const cardId of state.cards.ids()) {
            if (state.cards.get(cardId).key === key) {
                return state.zones.whereIs(cardId);
            }
        }
        return null;
    };

    // Player 2 pays 5 with a green card (4) and a red card (2) from a full red set.
    const propertyPaymentGame = (authorCollections = []) => {
        const { game, requestId } = debtCollectorGame({
            collections: {
                1: authorCollections,
                2: [['PROPERTY_GREEN_1'], ['PROPERTY_RED_1', 'PROPERTY_RED_2', 'PROPERTY_RED_3']],
            },
        });
        expectOk(payWith(game, requestId, [
            [zoneOfKey(game, 'PROPERTY_GREEN_1'), 'PROPERTY_GREEN_1'],
            [zoneOfKey(game, 'PROPERTY_RED_1'), 'PROPERTY_RED_1'],
        ]));
        return { game, requestId };
    };

    it('property waits in the pending zone, and the turn stays in responses', () => {
        const { game, requestId } = propertyPaymentGame();

        assert.deepEqual(keysIn(game, `pending:${requestId}`), ['PROPERTY_GREEN_1', 'PROPERTY_RED_1']);
        assert.equal(requestStatus(game, requestId), RequestStatus.AGREED);
        assert.equal(phaseOf(game), Phase.RESPONSES);

        // The emptied green collection is gone; the broken red set stays, two cards smaller.
        const state = game.getStateForTests();
        assert.equal(state.collections.idsOf(2).length, 1);
        assert.deepEqual(keysIn(game, zoneOfKey(game, 'PROPERTY_RED_2')), ['PROPERTY_RED_2', 'PROPERTY_RED_3']);
    });

    it('the author places each card, and the request closes after the last', () => {
        const { game, requestId } = propertyPaymentGame();

        const first = expectOk(place(game, requestId, 'PROPERTY_GREEN_1'));
        const greenCollectionId = game.getStateForTests().collections.idsOf(1)[0];
        assert.deepEqual(first.events.map(event => event.type), [Event.CARD_MOVED, Event.REQUEST_CHANGED]);
        assert.equal(requestStatus(game, requestId), RequestStatus.AGREED);

        const last = expectOk(place(game, requestId, 'PROPERTY_RED_1'));
        assert.deepEqual(last.events.slice(-2), [
            { type: Event.REQUEST_CHANGED, requestId, status: RequestStatus.CLOSED, noChain: [] },
            { type: Event.PHASE_CHANGED, playerId: 1, phase: Phase.ACTION },
        ]);
        assert.deepEqual(keysIn(game, `collection:${greenCollectionId}`), ['PROPERTY_GREEN_1']);
        assert.isFalse(game.getStateForTests().zones.hasZone(`pending:${requestId}`));
    });

    it('can place into one of the author\'s collections, if the card fits', () => {
        const { game, requestId } = propertyPaymentGame([
            ['PROPERTY_GREEN_2'],
            ['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2'],
        ]);
        const [greenId, blueId] = game.getStateForTests().collections.idsOf(1);

        expectError(place(game, requestId, 'PROPERTY_RED_1', greenId), Errors.CARD_DOESNT_FIT);
        expectError(place(game, requestId, 'PROPERTY_GREEN_1', blueId), Errors.CARD_DOESNT_FIT);
        expectOk(place(game, requestId, 'PROPERTY_GREEN_1', greenId));

        assert.deepEqual(keysIn(game, `collection:${greenId}`), ['PROPERTY_GREEN_2', 'PROPERTY_GREEN_1']);
    });

    it('only the author places, only cards from that request, only in their own collections', () => {
        const { game, requestId } = propertyPaymentGame();
        const greenId = game.findCardForTests(`pending:${requestId}`, 'PROPERTY_GREEN_1');
        const redLeftId = game.findCardForTests(zoneOfKey(game, 'PROPERTY_RED_2'), 'PROPERTY_RED_2');
        const player2CollectionId = game.getStateForTests().collections.idsOf(2)[0];
        const placeCommand = (fields) => {
            return game.dispatch({ type: Command.PLACE_PROPERTY, playerId: 1, requestId, ...fields });
        };

        expectError(
            game.dispatch({ type: Command.PLACE_PROPERTY, playerId: 2, requestId, cardId: greenId }),
            Errors.NOT_YOUR_RESPONSE,
        );
        expectError(placeCommand({ cardId: redLeftId }), Errors.CARD_NOT_THERE);
        expectError(placeCommand({ cardId: greenId, collectionId: player2CollectionId }), Errors.COLLECTION_NOT_YOURS);
        expectError(placeCommand({ cardId: greenId, requestId: 77 }), Errors.BAD_TARGET);
    });

    it('placing the card that completes a third set wins the game', () => {
        const { game, requestId } = propertyPaymentGame([
            ['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2'],
            ['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2'],
            ['PROPERTY_GREEN_2', 'PROPERTY_GREEN_3'],
        ]);
        const greenCollectionId = game.getStateForTests().collections.idsOf(1)[2];

        const result = expectOk(place(game, requestId, 'PROPERTY_GREEN_1', greenCollectionId));

        assert.deepEqual(
            result.events.filter(event => event.type === Event.GAME_WON),
            [{ type: Event.GAME_WON, playerId: 1 }],
        );
        assert.equal(game.getStateForTests().status.stage, Stage.FINISHED);
    });
});
