const { assert } = require('chai');
const { Command } = require('../../src/protocol/commands');
const { Errors } = require('../../src/protocol/errors');
const { Event } = require('../../src/protocol/events');
const { buildTestGame } = require('../helpers/buildTestGame');
const { expectOk, expectError, eventsOfType } = require('../helpers/expectResult');
const { keysIn, turnOf } = require('../helpers/readState');
const { requestOpenedFor } = require('../helpers/requests');

const addBuilding = (game, key, collectionId, playerId = 1) => {
    const cardId = game.findCardForTests(`hand:${playerId}`, key);
    return game.dispatch({ type: Command.ADD_BUILDING, playerId, cardId, collectionId });
};

// Plays a super rent on player 2 for the collection, lets player 2 pay nothing (they have
// nothing) so the turn can go on, and returns the amount charged.
const superRentCharged = (game, collectionId) => {
    const cardId = game.findCardForTests('hand:1', 'SUPER_RENT');
    const result = expectOk(game.dispatch({
        type: Command.PLAY_ACTION,
        playerId: 1,
        cardId,
        collectionId,
        targetPlayerId: 2,
    }));
    const [opened] = eventsOfType(result, Event.REQUEST_OPENED);

    expectOk(game.dispatch({ type: Command.PAY, playerId: 2, requestId: opened.requestId, cardIds: [] }));
    return opened.payload.amount;
};

const collectionIdsOf = (game, playerId) => {
    return game.getStateForTests().collections.idsOf(playerId);
};

describe('addBuilding', () => {
    it('puts a house from the hand on a complete set and uses an action', () => {
        const game = buildTestGame({
            hands: { 1: ['HOUSE'] },
            collections: { 1: [['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2']] },
            drawn: true,
        });
        const houseId = game.findCardForTests('hand:1', 'HOUSE');

        const result = expectOk(addBuilding(game, 'HOUSE', 1));

        assert.deepEqual(eventsOfType(result, Event.CARD_MOVED), [
            { type: Event.CARD_MOVED, cardId: houseId, from: 'hand:1', to: 'collection:1' },
        ]);
        assert.deepEqual(keysIn(game, 'collection:1'), ['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2', 'HOUSE']);
        assert.equal(turnOf(game).actionsUsed, 1);
    });

    it('puts a hotel on a set that has a house', () => {
        const game = buildTestGame({
            hands: { 1: ['HOTEL'] },
            collections: { 1: [['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2', 'HOUSE']] },
            drawn: true,
        });

        expectOk(addBuilding(game, 'HOTEL', 1));

        assert.deepEqual(keysIn(game, 'collection:1'), ['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2', 'HOUSE', 'HOTEL']);
    });

    it('a house needs a complete set', () => {
        const game = buildTestGame({
            hands: { 1: ['HOUSE'] },
            collections: { 1: [['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2'], ['SUPER_WILD_PROPERTY']] },
            drawn: true,
        });

        expectError(addBuilding(game, 'HOUSE', 1), Errors.CARD_DOESNT_FIT);
        expectError(addBuilding(game, 'HOUSE', 2), Errors.CARD_DOESNT_FIT);
    });

    it('no house on transport or utility sets', () => {
        const game = buildTestGame({
            hands: { 1: ['HOUSE'] },
            collections: {
                1: [
                    ['PROPERTY_BLACK_1', 'PROPERTY_BLACK_2', 'PROPERTY_BLACK_3', 'PROPERTY_BLACK_4'],
                    ['PROPERTY_PINK_1', 'PROPERTY_PINK_2'],
                ],
            },
            drawn: true,
        });

        expectError(addBuilding(game, 'HOUSE', 1), Errors.CARD_DOESNT_FIT);
        expectError(addBuilding(game, 'HOUSE', 2), Errors.CARD_DOESNT_FIT);
    });

    it('a transport set made of wild cards is still transport', () => {
        const game = buildTestGame({
            hands: { 1: ['HOUSE'] },
            collections: {
                1: [[
                    'WILD_PROPERTY_CYAN_BLACK',
                    'WILD_PROPERTY_GREEN_BLACK',
                    'WILD_PROPERTY_PINK_BLACK',
                    'SUPER_WILD_PROPERTY',
                ]],
            },
            drawn: true,
        });
        const state = game.getStateForTests();
        for (const cardId of state.zones.cardsIn('collection:1')) {
            if (state.cards.get(cardId).hasTag('superWildProperty')) {
                continue;
            }
            state.cards.get(cardId).activeSet = 'black';
        }

        expectError(addBuilding(game, 'HOUSE', 1), Errors.CARD_DOESNT_FIT);
    });

    it('one house and one hotel per set, and a hotel only on a house', () => {
        const game = buildTestGame({
            hands: { 1: ['HOUSE', 'HOTEL', 'HOTEL'] },
            collections: {
                1: [
                    ['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2', 'HOUSE'],
                    ['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2'],
                    ['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2', 'PROPERTY_GREEN_3', 'HOUSE', 'HOTEL'],
                ],
            },
            drawn: true,
        });

        expectError(addBuilding(game, 'HOUSE', 1), Errors.CARD_DOESNT_FIT);
        expectError(addBuilding(game, 'HOTEL', 2), Errors.CARD_DOESNT_FIT);
        expectError(addBuilding(game, 'HOTEL', 3), Errors.CARD_DOESNT_FIT);
        assert.equal(turnOf(game).actionsUsed, 0);
    });

    it('refuses cards that aren\'t buildings, or aren\'t in the hand', () => {
        const game = buildTestGame({
            hands: { 1: ['CASH_1'], 2: ['HOUSE'] },
            collections: { 1: [['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2']] },
            drawn: true,
        });
        const player2House = game.findCardForTests('hand:2', 'HOUSE');

        expectError(addBuilding(game, 'CASH_1', 1), Errors.CARD_CANT_DO_THAT);
        expectError(
            game.dispatch({ type: Command.ADD_BUILDING, playerId: 1, cardId: player2House, collectionId: 1 }),
            Errors.CARD_NOT_THERE,
        );
    });

    it('needs one of the player\'s own collections', () => {
        const game = buildTestGame({
            hands: { 1: ['HOUSE'] },
            collections: { 2: [['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2']] },
            drawn: true,
        });

        expectError(addBuilding(game, 'HOUSE', undefined), Errors.BAD_COMMAND);
        expectError(addBuilding(game, 'HOUSE', 99), Errors.BAD_TARGET);
        expectError(addBuilding(game, 'HOUSE', 1), Errors.COLLECTION_NOT_YOURS);
    });

    it('only in the turn owner\'s action phase, with an action left', () => {
        const game = buildTestGame({
            hands: { 1: ['HOUSE'], 2: ['HOUSE'] },
            collections: {
                1: [['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2']],
                2: [['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2']],
            },
        });

        expectError(addBuilding(game, 'HOUSE', 1), Errors.WRONG_PHASE);

        game.getStateForTests().turn.hasDrawn = true;
        expectError(addBuilding(game, 'HOUSE', 2, 2), Errors.NOT_YOUR_TURN);

        game.getStateForTests().turn.actionsUsed = 3;
        expectError(addBuilding(game, 'HOUSE', 1), Errors.NO_ACTIONS_LEFT);
    });
});

describe('buildings and rent', () => {
    it('a house adds 3 and a hotel 4 to the set\'s rent', () => {
        const game = buildTestGame({
            hands: { 1: ['SUPER_RENT', 'SUPER_RENT', 'SUPER_RENT'] },
            collections: {
                1: [
                    ['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2'],
                    ['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2', 'HOUSE'],
                    ['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2', 'HOUSE', 'HOTEL'],
                ],
            },
            settings: { actionsPerTurn: 5 },
            drawn: true,
        });

        const amounts = [1, 2, 3].map(collectionId => superRentCharged(game, collectionId));

        assert.deepEqual(amounts, [8, 11, 15]);
    });

    it('Double the Rent doubles the buildings too', () => {
        const game = buildTestGame({
            hands: { 1: ['RENT_BLUE_GREEN', 'DOUBLE_THE_RENT'] },
            collections: { 1: [['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2', 'HOUSE']] },
            drawn: true,
        });
        const rentId = game.findCardForTests('hand:1', 'RENT_BLUE_GREEN');
        const doubleId = game.findCardForTests('hand:1', 'DOUBLE_THE_RENT');

        const result = expectOk(game.dispatch({
            type: Command.PLAY_ACTION,
            playerId: 1,
            cardId: rentId,
            collectionId: 1,
            augmentCardIds: [doubleId],
        }));

        assert.equal(eventsOfType(result, Event.REQUEST_OPENED)[0].payload.amount, 22);
    });
});

describe('buildings when a set breaks', () => {
    // Player 1 has played a birthday (2 each) on player 2, whose brown set (1 + 1) has a house
    // (3) and a hotel (4).
    const debtOnBuiltSet = () => {
        const game = buildTestGame({
            hands: { 1: ['BIRTHDAY'] },
            collections: {
                2: [['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2', 'HOUSE', 'HOTEL'], ['PROPERTY_BLUE_1']],
            },
            banks: { 2: ['CASH_1'] },
            drawn: true,
        });
        const cardId = game.findCardForTests('hand:1', 'BIRTHDAY');
        const played = expectOk(game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId }));
        return { game, requestId: requestOpenedFor(played, 2) };
    };

    const payWith = (game, requestId, keys) => {
        const cardIds = keys.map(([zoneId, key]) => game.findCardForTests(zoneId, key));
        return game.dispatch({ type: Command.PAY, playerId: 2, requestId, cardIds });
    };

    it('moving a card out of a complete set sends its buildings to the owner\'s bank', () => {
        const game = buildTestGame({
            collections: {
                1: [['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2', 'HOUSE', 'HOTEL']],
            },
            drawn: true,
        });
        const blueId = game.findCardForTests('collection:1', 'PROPERTY_BLUE_1');

        expectOk(game.dispatch({ type: Command.MOVE_PROPERTY, playerId: 1, cardId: blueId }));

        assert.deepEqual(keysIn(game, 'collection:1'), ['PROPERTY_BLUE_2']);
        assert.deepEqual(keysIn(game, 'bank:1'), ['HOUSE', 'HOTEL']);
    });

    it('houses and hotels can\'t be moved like property', () => {
        const game = buildTestGame({
            collections: { 1: [['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2', 'HOUSE']] },
            drawn: true,
        });
        const houseId = game.findCardForTests('collection:1', 'HOUSE');

        expectError(game.dispatch({ type: Command.MOVE_PROPERTY, playerId: 1, cardId: houseId }), Errors.CARD_CANT_DO_THAT);
    });

    it('paying with a card from the set sends the buildings to the payer\'s bank', () => {
        const { game, requestId } = debtOnBuiltSet();

        expectOk(payWith(game, requestId, [['bank:2', 'CASH_1'], ['collection:1', 'PROPERTY_BROWN_1']]));

        assert.deepEqual(keysIn(game, 'collection:1'), ['PROPERTY_BROWN_2']);
        assert.deepEqual(keysIn(game, 'bank:2'), ['HOUSE', 'HOTEL']);
        assert.deepEqual(keysIn(game, 'bank:1'), ['CASH_1']);
        assert.deepEqual(keysIn(game, `pending:${requestId}`), ['PROPERTY_BROWN_1']);
    });

    it('paying with the house sends the hotel that stood on it to the payer\'s bank', () => {
        const { game, requestId } = debtOnBuiltSet();

        expectOk(payWith(game, requestId, [['collection:1', 'HOUSE']]));

        assert.deepEqual(keysIn(game, 'bank:1'), ['HOUSE']);
        assert.deepEqual(keysIn(game, 'bank:2'), ['CASH_1', 'HOTEL']);
        assert.deepEqual(keysIn(game, 'collection:1'), ['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2']);
    });

    it('a collection left holding only buildings is removed', () => {
        const { game, requestId } = debtOnBuiltSet();

        expectOk(payWith(game, requestId, [
            ['collection:1', 'PROPERTY_BROWN_1'],
            ['collection:1', 'PROPERTY_BROWN_2'],
        ]));

        assert.deepEqual(collectionIdsOf(game, 2), [2]);
        assert.deepEqual(keysIn(game, 'bank:2'), ['CASH_1', 'HOUSE', 'HOTEL']);
    });
});
