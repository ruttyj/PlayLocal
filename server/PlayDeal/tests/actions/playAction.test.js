const { assert } = require('chai');
const { Command } = require('../../src/protocol/commands');
const { Errors } = require('../../src/protocol/errors');
const { Event } = require('../../src/protocol/events');
const { Phase, currentPhase } = require('../../src/rules/phases');
const { RequestKind } = require('../../src/state/Request');
const { buildTestGame } = require('../helpers/buildTestGame');
const { expectOk, expectError, eventsOfType } = require('../helpers/expectResult');
const { keysIn, turnOf } = require('../helpers/readState');
const { requestOpenedFor } = require('../helpers/requests');

// fields: the ability's extra command fields (targetPlayerId, collectionId, augmentCardIds).
const playFromHand = (game, key, fields = {}) => {
    const cardId = game.findCardForTests('hand:1', key);
    return game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId, ...fields });
};

const phaseOf = (game) => {
    return currentPhase(game.getStateForTests());
};

// { targetId: amount } for every request the result opened.
const amountsByTarget = (result) => {
    const amounts = {};
    for (const event of eventsOfType(result, Event.REQUEST_OPENED)) {
        amounts[event.targetId] = event.payload.amount;
    }
    return amounts;
};

describe('playAction', () => {
    describe('collectValue', () => {
        it('a debt collector asks one opponent for 5', () => {
            const game = buildTestGame({ hands: { 1: ['DEBT_COLLECTOR'] }, drawn: true });
            const cardId = game.findCardForTests('hand:1', 'DEBT_COLLECTOR');

            const result = expectOk(playFromHand(game, 'DEBT_COLLECTOR', { targetPlayerId: 2 }));

            assert.deepEqual(result.events, [
                { type: Event.CARD_MOVED, cardId, from: 'hand:1', to: 'active' },
                { type: Event.ACTION_USED, playerId: 1, actionsUsed: 1 },
                {
                    type: Event.REQUEST_OPENED,
                    requestId: 1,
                    kind: RequestKind.PAY_VALUE,
                    authorId: 1,
                    targetId: 2,
                    sourceCardId: cardId,
                    payload: { amount: 5 },
                    contestable: true,
                },
                { type: Event.PHASE_CHANGED, playerId: 1, phase: Phase.RESPONSES },
            ]);
        });

        it('a birthday asks every other player for 2, one request each, from the same card', () => {
            const game = buildTestGame({ players: 3, hands: { 1: ['BIRTHDAY'] }, drawn: true });
            const cardId = game.findCardForTests('hand:1', 'BIRTHDAY');

            const result = expectOk(playFromHand(game, 'BIRTHDAY'));

            assert.deepEqual(amountsByTarget(result), { 2: 2, 3: 2 });
            const sources = eventsOfType(result, Event.REQUEST_OPENED).map(event => event.sourceCardId);
            assert.deepEqual(sources, [cardId, cardId]);
            assert.deepEqual(keysIn(game, 'active'), ['BIRTHDAY']);
            assert.equal(phaseOf(game), Phase.RESPONSES);
        });

        it('a card aimed at one player needs an opponent as the target', () => {
            const game = buildTestGame({ players: 3, hands: { 1: ['DEBT_COLLECTOR'] }, drawn: true });

            expectError(playFromHand(game, 'DEBT_COLLECTOR'), Errors.BAD_TARGET);
            expectError(playFromHand(game, 'DEBT_COLLECTOR', { targetPlayerId: 1 }), Errors.BAD_TARGET);
            expectError(playFromHand(game, 'DEBT_COLLECTOR', { targetPlayerId: 4 }), Errors.BAD_TARGET);

            assert.deepEqual(keysIn(game, 'hand:1'), ['DEBT_COLLECTOR']);
            assert.equal(turnOf(game).actionsUsed, 0);
        });

        it('a card aimed at everyone refuses a target', () => {
            const game = buildTestGame({ hands: { 1: ['BIRTHDAY'] }, drawn: true });

            expectError(playFromHand(game, 'BIRTHDAY', { targetPlayerId: 2 }), Errors.BAD_COMMAND);
        });
    });

    describe('refusals for every ability', () => {
        it('refuses cards with no ability of their own', () => {
            const game = buildTestGame({
                hands: { 1: ['NOPE', 'DOUBLE_THE_RENT', 'CASH_1'] },
                drawn: true,
            });

            expectError(playFromHand(game, 'NOPE'), Errors.CARD_CANT_DO_THAT);
            expectError(playFromHand(game, 'DOUBLE_THE_RENT'), Errors.CARD_CANT_DO_THAT);
            expectError(playFromHand(game, 'CASH_1'), Errors.CARD_CANT_DO_THAT);
        });

        it('only in the turn owner\'s action phase', () => {
            const game = buildTestGame({ hands: { 1: ['BIRTHDAY', 'DEBT_COLLECTOR'], 2: ['BIRTHDAY'] } });

            expectError(playFromHand(game, 'BIRTHDAY'), Errors.WRONG_PHASE);

            game.getStateForTests().turn.hasDrawn = true;
            const player2Birthday = game.findCardForTests('hand:2', 'BIRTHDAY');
            expectError(
                game.dispatch({ type: Command.PLAY_ACTION, playerId: 2, cardId: player2Birthday }),
                Errors.NOT_YOUR_TURN,
            );

            expectOk(playFromHand(game, 'BIRTHDAY'));
            expectError(playFromHand(game, 'DEBT_COLLECTOR', { targetPlayerId: 2 }), Errors.WRONG_PHASE);
        });

        it('needs an action left', () => {
            const game = buildTestGame({ hands: { 1: ['BIRTHDAY'] }, drawn: true });
            game.getStateForTests().turn.actionsUsed = 3;

            expectError(playFromHand(game, 'BIRTHDAY'), Errors.NO_ACTIONS_LEFT);
        });
    });

    describe('chargeRent', () => {
        it('charges every other player the rent of the chosen collection', () => {
            const game = buildTestGame({
                players: 3,
                hands: { 1: ['RENT_BLUE_GREEN'] },
                collections: { 1: [['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2']] },
                drawn: true,
            });

            const result = expectOk(playFromHand(game, 'RENT_BLUE_GREEN', { collectionId: 1 }));

            assert.deepEqual(amountsByTarget(result), { 2: 4, 3: 4 });
            const payloads = eventsOfType(result, Event.REQUEST_OPENED).map(event => event.payload);
            assert.deepEqual(payloads[0], { amount: 4, collectionId: 1 });
            assert.equal(turnOf(game).actionsUsed, 1);
        });

        it('the rent follows the set\'s table for the number of cards', () => {
            const game = buildTestGame({
                hands: { 1: ['RENT_BLUE_GREEN', 'RENT_BLUE_GREEN'] },
                collections: {
                    1: [
                        ['PROPERTY_GREEN_1'],
                        ['PROPERTY_GREEN_2', 'PROPERTY_GREEN_3', 'WILD_PROPERTY_GREEN_BLUE'],
                    ],
                },
                drawn: true,
            });
            // The wild starts on blue; it counts towards green once flipped.
            const state = game.getStateForTests();
            state.cards.get(game.findCardForTests('collection:2', 'WILD_PROPERTY_GREEN_BLUE')).activeSet = 'green';

            const oneCard = expectOk(playFromHand(game, 'RENT_BLUE_GREEN', { collectionId: 1 }));
            assert.deepEqual(amountsByTarget(oneCard), { 2: 2 });

            // Answer it so the turn is back in the action phase.
            const requestId = requestOpenedFor(oneCard, 2);
            expectOk(game.dispatch({ type: Command.PAY, playerId: 2, requestId, cardIds: [] }));

            // Four green cards (an overfilled set) are charged as a full set of three.
            const fullSet = expectOk(playFromHand(game, 'RENT_BLUE_GREEN', { collectionId: 2 }));
            assert.deepEqual(amountsByTarget(fullSet), { 2: 7 });
        });

        it('a collection of super wilds and one brown card is charged as brown', () => {
            const game = buildTestGame({
                hands: { 1: ['RENT_BROWN_CYAN'] },
                collections: { 1: [['SUPER_WILD_PROPERTY', 'SUPER_WILD_PROPERTY', 'PROPERTY_BROWN_1']] },
                drawn: true,
            });

            const result = expectOk(playFromHand(game, 'RENT_BROWN_CYAN', { collectionId: 1 }));

            assert.deepEqual(amountsByTarget(result), { 2: 2 });
        });

        it('a super rent is charged to one opponent, for any set', () => {
            const game = buildTestGame({
                players: 3,
                hands: { 1: ['SUPER_RENT'] },
                collections: { 1: [['PROPERTY_BLUE_1']] },
                drawn: true,
            });

            expectError(playFromHand(game, 'SUPER_RENT', { collectionId: 1 }), Errors.BAD_TARGET);
            const result = expectOk(playFromHand(game, 'SUPER_RENT', { collectionId: 1, targetPlayerId: 3 }));

            assert.deepEqual(amountsByTarget(result), { 3: 3 });
        });

        it('refuses a collection the rent card doesn\'t cover', () => {
            const game = buildTestGame({
                hands: { 1: ['RENT_BLUE_GREEN'] },
                collections: { 1: [['PROPERTY_RED_1'], ['SUPER_WILD_PROPERTY']] },
                drawn: true,
            });

            expectError(playFromHand(game, 'RENT_BLUE_GREEN', { collectionId: 1 }), Errors.CARD_DOESNT_FIT);
            expectError(playFromHand(game, 'RENT_BLUE_GREEN', { collectionId: 2 }), Errors.CARD_DOESNT_FIT);
            assert.deepEqual(keysIn(game, 'hand:1'), ['RENT_BLUE_GREEN']);
        });

        it('refuses a missing collection, or someone else\'s', () => {
            const game = buildTestGame({
                hands: { 1: ['RENT_BLUE_GREEN'] },
                collections: { 2: [['PROPERTY_GREEN_1']] },
                drawn: true,
            });

            expectError(playFromHand(game, 'RENT_BLUE_GREEN'), Errors.BAD_COMMAND);
            expectError(playFromHand(game, 'RENT_BLUE_GREEN', { collectionId: 9 }), Errors.BAD_TARGET);
            expectError(playFromHand(game, 'RENT_BLUE_GREEN', { collectionId: 1 }), Errors.COLLECTION_NOT_YOURS);
        });
    });

    describe('Double the Rent', () => {
        const doubleTheRentGame = (handKeys) => {
            return buildTestGame({
                hands: { 1: handKeys },
                collections: { 1: [['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2']] },
                drawn: true,
            });
        };

        const doublesInHand = (game) => {
            const doubles = [];
            for (const cardId of game.getStateForTests().zones.cardsIn('hand:1')) {
                if (game.getStateForTests().cards.get(cardId).key === 'DOUBLE_THE_RENT') {
                    doubles.push(cardId);
                }
            }
            return doubles;
        };

        it('doubles the rent and uses an action of its own', () => {
            const game = doubleTheRentGame(['RENT_BLUE_GREEN', 'DOUBLE_THE_RENT']);

            const result = expectOk(playFromHand(game, 'RENT_BLUE_GREEN', {
                collectionId: 1,
                augmentCardIds: doublesInHand(game),
            }));

            assert.deepEqual(amountsByTarget(result), { 2: 8 });
            assert.deepEqual(keysIn(game, 'active'), ['RENT_BLUE_GREEN', 'DOUBLE_THE_RENT']);
            assert.equal(turnOf(game).actionsUsed, 2);
        });

        it('two of them make it four times the rent, using three actions', () => {
            const game = doubleTheRentGame(['RENT_BLUE_GREEN', 'DOUBLE_THE_RENT', 'DOUBLE_THE_RENT']);

            const result = expectOk(playFromHand(game, 'RENT_BLUE_GREEN', {
                collectionId: 1,
                augmentCardIds: doublesInHand(game),
            }));

            assert.deepEqual(amountsByTarget(result), { 2: 16 });
            assert.equal(turnOf(game).actionsUsed, 3);
        });

        it('needs an action for every card, changing nothing otherwise', () => {
            const game = doubleTheRentGame(['RENT_BLUE_GREEN', 'DOUBLE_THE_RENT']);
            game.getStateForTests().turn.actionsUsed = 2;

            const result = playFromHand(game, 'RENT_BLUE_GREEN', {
                collectionId: 1,
                augmentCardIds: doublesInHand(game),
            });

            expectError(result, Errors.NO_ACTIONS_LEFT);
            assert.deepEqual(keysIn(game, 'hand:1'), ['RENT_BLUE_GREEN', 'DOUBLE_THE_RENT']);
        });

        it('only goes with a rent card', () => {
            const game = doubleTheRentGame(['BIRTHDAY', 'DOUBLE_THE_RENT']);

            const result = playFromHand(game, 'BIRTHDAY', { augmentCardIds: doublesInHand(game) });

            expectError(result, Errors.BAD_COMMAND);
        });

        it('refuses augments that aren\'t Double the Rent, aren\'t in the hand, or repeat', () => {
            const game = doubleTheRentGame(['RENT_BLUE_GREEN', 'DOUBLE_THE_RENT', 'CASH_1']);
            const rentId = game.findCardForTests('hand:1', 'RENT_BLUE_GREEN');
            const doubleId = doublesInHand(game)[0];
            const cashId = game.findCardForTests('hand:1', 'CASH_1');
            const play = (augmentCardIds) => {
                return playFromHand(game, 'RENT_BLUE_GREEN', { collectionId: 1, augmentCardIds });
            };

            expectError(play([cashId]), Errors.CARD_CANT_DO_THAT);
            expectError(play([999]), Errors.CARD_NOT_THERE);
            expectError(play([doubleId, doubleId]), Errors.BAD_COMMAND);
            expectError(play([rentId]), Errors.BAD_COMMAND);
            expectError(play(doubleId), Errors.BAD_COMMAND);
            assert.equal(turnOf(game).actionsUsed, 0);
        });
    });
});
