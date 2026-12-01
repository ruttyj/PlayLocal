import { assert } from 'chai';
import { Command } from '../../src/protocol/commands.js';
import { legalMoves } from '../../src/rules/legalMoves.js';
import { buildTestGame } from '../helpers/buildTestGame.js';
import { expectOk } from '../helpers/expectResult.js';
import { requestOpenedFor, sayNo } from '../helpers/requests.js';

// What each player may do now as moves (rules/legalMoves.js), checked against the table a test
// lays out. Every move picked out here is also dispatched, to show the command stands as is.

const movesOf = (game, playerId, type) => {
    return legalMoves(game.getStateForTests(), playerId).filter(move => move.command.type === type);
};

const typesOf = (game, playerId) => {
    return [...new Set(legalMoves(game.getStateForTests(), playerId).map(move => move.command.type))];
};

const playDebtCall = (game, targetId) => {
    const debtCall = game.findCardForTests('hand:1', 'DEBT_CALL');
    const played = expectOk(game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId: debtCall, targetPlayerId: targetId }));
    return requestOpenedFor(played, targetId);
};

describe('playDeal legalMoves', () => {
    describe('turn phases', () => {
        it('offers the turn owner only the draw before drawing, and nobody else anything', () => {
            const game = buildTestGame({ deck: { CASH_1: 4 } });

            assert.deepEqual(legalMoves(game.getStateForTests(), 1), [
                { command: { type: Command.DRAW_CARDS, playerId: 1 }, label: 'Draw', targets: [] },
            ]);
            assert.deepEqual(legalMoves(game.getStateForTests(), 2), []);
        });

        it('offers a discard to pick once over the hand limit, suggesting the first cards', () => {
            const game = buildTestGame({ hands: { 1: ['CASH_1', 'CASH_2', 'CASH_3', 'CASH_4'] }, drawn: true, settings: { maxHandSize: 2 } });
            expectOk(game.dispatch({ type: Command.END_TURN, playerId: 1 }));
            const handIds = game.getStateForTests().zones.cardsIn('hand:1');

            const [discard] = movesOf(game, 1, Command.DISCARD);

            assert.deepEqual(discard, {
                command: { type: Command.DISCARD, playerId: 1, cardIds: handIds.slice(0, 2) },
                label: 'Discard',
                targets: [{ zoneId: 'discard' }],
                picks: [{ field: 'cardIds', kind: 'cards', options: handIds, min: 1, max: 2 }],
            });
            assert.deepEqual(typesOf(game, 1), [Command.DISCARD]);
            expectOk(game.dispatch(discard.command));
        });
    });

    describe('cards from the hand', () => {
        it('banks each bankable card, and plays a property into each collection it fits or a new one', () => {
            const game = buildTestGame({
                hands: { 1: ['CASH_1', 'PROPERTY_BLUE_1'] },
                collections: { 1: [['PROPERTY_BLUE_2'], ['PROPERTY_RED_1']] },
                drawn: true,
            });
            const cash = game.findCardForTests('hand:1', 'CASH_1');
            const blue = game.findCardForTests('hand:1', 'PROPERTY_BLUE_1');

            assert.deepEqual(movesOf(game, 1, Command.BANK_CARD), [{
                command: { type: Command.BANK_CARD, playerId: 1, cardId: cash },
                label: 'Bank',
                source: { zoneId: 'hand:1', cardId: cash },
                targets: [{ zoneId: 'bank:1' }],
            }]);

            const plays = movesOf(game, 1, Command.PLAY_PROPERTY);
            assert.deepEqual(plays.map(move => move.command), [
                { type: Command.PLAY_PROPERTY, playerId: 1, cardId: blue, collectionId: 1 },
                { type: Command.PLAY_PROPERTY, playerId: 1, cardId: blue },
            ]);
            assert.deepEqual(plays.map(move => move.targets), [[{ zoneId: 'collection:1' }], [{ area: 'newCollection' }]]);
            expectOk(game.dispatch(plays[0].command));
        });

        it('adds a building only to a collection it fits', () => {
            const game = buildTestGame({
                hands: { 1: ['HOUSE', 'HOTEL'] },
                collections: { 1: [['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2'], ['PROPERTY_BLUE_1']] },
                drawn: true,
            });
            const house = game.findCardForTests('hand:1', 'HOUSE');

            const builds = movesOf(game, 1, Command.ADD_BUILDING);

            assert.deepEqual(builds.map(move => [move.command, move.targets]), [
                [{ type: Command.ADD_BUILDING, playerId: 1, cardId: house, collectionId: 1 }, [{ zoneId: 'collection:1' }]],
            ]);
            expectOk(game.dispatch(builds[0].command));
        });

        it('leaves out the moves that cost an action once all are used', () => {
            const game = buildTestGame({
                hands: { 1: ['CASH_1', 'DEBT_CALL', 'WILD_PROPERTY_RED_YELLOW'] },
                collections: { 1: [['PROPERTY_RED_1', 'PROPERTY_RED_2']] },
                drawn: true,
            });
            game.getStateForTests().turn.actionsUsed = 3;

            assert.deepEqual(typesOf(game, 1), [Command.MOVE_PROPERTY, Command.FLIP_WILD, Command.END_TURN]);
        });
    });

    describe('free moves on the table', () => {
        it('moves a property to another collection it fits, or out to a new one unless it is alone', () => {
            const game = buildTestGame({
                collections: { 1: [['PROPERTY_RED_1', 'PROPERTY_RED_2'], ['WILD_PROPERTY_RED_YELLOW']] },
                drawn: true,
            });
            const red = game.findCardForTests('collection:1', 'PROPERTY_RED_1');
            const wild = game.findCardForTests('collection:2', 'WILD_PROPERTY_RED_YELLOW');

            const moves = movesOf(game, 1, Command.MOVE_PROPERTY).map(move => [move.source, move.targets]);

            assert.deepInclude(moves, [{ zoneId: 'collection:1', cardId: red }, [{ zoneId: 'collection:2' }]]);
            assert.deepInclude(moves, [{ zoneId: 'collection:1', cardId: red }, [{ area: 'newCollection' }]]);
            assert.deepInclude(moves, [{ zoneId: 'collection:2', cardId: wild }, [{ zoneId: 'collection:1' }]]);
            assert.notDeepInclude(moves, [{ zoneId: 'collection:2', cardId: wild }, [{ area: 'newCollection' }]]);
        });

        it('flips a wild in the hand or alone in a collection, but not the super wild', () => {
            const game = buildTestGame({
                hands: { 1: ['WILD_PROPERTY_GREEN_BLUE', 'SUPER_WILD_PROPERTY'] },
                collections: { 1: [['WILD_PROPERTY_RED_YELLOW'], ['PROPERTY_CYAN_1', 'WILD_PROPERTY_CYAN_BROWN']] },
                drawn: true,
            });
            const inHand = game.findCardForTests('hand:1', 'WILD_PROPERTY_GREEN_BLUE');
            const alone = game.findCardForTests('collection:1', 'WILD_PROPERTY_RED_YELLOW');

            const flips = movesOf(game, 1, Command.FLIP_WILD);

            assert.deepEqual(flips.map(move => move.source), [
                { zoneId: 'hand:1', cardId: inHand },
                { zoneId: 'collection:1', cardId: alone },
            ]);
            assert.deepEqual(flips[0].targets, []);
            expectOk(game.dispatch(flips[1].command));
        });
    });

    describe('action cards', () => {
        it('aims a card at one player per opponent, and a card for everyone at the centre', () => {
            const game = buildTestGame({ players: 3, hands: { 1: ['DEBT_CALL', 'BLOCK_PARTY', 'DRAW_CARDS'] }, drawn: true });
            const debtCall = game.findCardForTests('hand:1', 'DEBT_CALL');
            const blockParty = game.findCardForTests('hand:1', 'BLOCK_PARTY');

            const plays = movesOf(game, 1, Command.PLAY_ACTION);
            const ofCard = cardId => plays.filter(move => move.command.cardId === cardId);

            assert.deepEqual(ofCard(debtCall).map(move => move.targets), [[{ playerId: 2 }], [{ playerId: 3 }]]);
            assert.deepEqual(ofCard(debtCall)[1].command, { type: Command.PLAY_ACTION, playerId: 1, cardId: debtCall, targetPlayerId: 3 });
            assert.deepEqual(ofCard(blockParty).map(move => move.targets), [[{ area: 'play' }]]);
            assert.lengthOf(plays, 4, 'Draw Cards goes to the centre too');
        });

        it('charges rent on each collection the card covers, with Rent Hikes as a pick', () => {
            const game = buildTestGame({
                players: 3,
                hands: { 1: ['RENT_BLUE_GREEN', 'SUPER_RENT', 'RENT_HIKE', 'RENT_HIKE'] },
                collections: { 1: [['PROPERTY_BLUE_1'], ['PROPERTY_RED_1']] },
                drawn: true,
            });
            const blueGreen = game.findCardForTests('hand:1', 'RENT_BLUE_GREEN');
            const superRent = game.findCardForTests('hand:1', 'SUPER_RENT');
            const hikes = game.getStateForTests().zones.cardsIn('hand:1').slice(2);

            const plays = movesOf(game, 1, Command.PLAY_ACTION);
            const [blueGreenRent] = plays.filter(move => move.command.cardId === blueGreen);
            const superRents = plays.filter(move => move.command.cardId === superRent);

            assert.deepEqual(blueGreenRent, {
                command: { type: Command.PLAY_ACTION, playerId: 1, cardId: blueGreen, collectionId: 1 },
                label: 'Play',
                source: { zoneId: 'hand:1', cardId: blueGreen },
                targets: [{ zoneId: 'collection:1' }],
                picks: [{ field: 'augmentCardIds', kind: 'cards', options: hikes, min: 0, max: 2 }],
            });
            assert.deepEqual(superRents.map(move => move.targets), [
                [{ zoneId: 'collection:1' }, { playerId: 2 }],
                [{ zoneId: 'collection:1' }, { playerId: 3 }],
                [{ zoneId: 'collection:2' }, { playerId: 2 }],
                [{ zoneId: 'collection:2' }, { playerId: 3 }],
            ]);
            expectOk(game.dispatch({ ...blueGreenRent.command, augmentCardIds: hikes }));
        });

        it('steals or swaps only cards outside complete sets, and takes over only complete sets', () => {
            const game = buildTestGame({
                hands: { 1: ['SWAP_PROPERTY', 'STEAL_PROPERTY', 'HOSTILE_TAKEOVER'] },
                collections: {
                    1: [['PROPERTY_RED_1']],
                    2: [['PROPERTY_BLUE_1'], ['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2']],
                },
                drawn: true,
            });
            const red = game.findCardForTests('collection:1', 'PROPERTY_RED_1');
            const blue = game.findCardForTests('collection:2', 'PROPERTY_BLUE_1');
            const playsOf = key => movesOf(game, 1, Command.PLAY_ACTION)
                .filter(move => move.command.cardId === game.findCardForTests('hand:1', key));

            assert.deepEqual(playsOf('STEAL_PROPERTY').map(move => move.targets), [
                [{ playerId: 2, zoneId: 'collection:2', cardId: blue }],
            ]);
            const [swap] = playsOf('SWAP_PROPERTY');
            assert.deepEqual(swap.targets, [
                { playerId: 2, zoneId: 'collection:2', cardId: blue },
                { playerId: 1, zoneId: 'collection:1', cardId: red },
            ]);
            assert.include(swap.command, { targetPlayerId: 2, targetCardId: blue, offeredCardId: red });
            assert.deepEqual(playsOf('HOSTILE_TAKEOVER').map(move => move.targets), [
                [{ playerId: 2, zoneId: 'collection:3' }],
            ]);
            expectOk(game.dispatch(swap.command));
        });
    });

    describe('responses', () => {
        it('offers the payer a suggested payment with the cards to pick from, and a "No" per card held', () => {
            const game = buildTestGame({
                hands: { 1: ['DEBT_CALL'], 2: ['NOPE'] },
                banks: { 2: ['CASH_1', 'CASH_1', 'CASH_1', 'CASH_10'] },
                drawn: true,
            });
            const requestId = playDebtCall(game, 2);
            const bankIds = game.getStateForTests().zones.cardsIn('bank:2');
            const nope = game.findCardForTests('hand:2', 'NOPE');

            assert.deepEqual(legalMoves(game.getStateForTests(), 2), [
                {
                    command: { type: Command.SAY_NO, playerId: 2, requestId, cardId: nope },
                    label: 'Nope',
                    source: { zoneId: 'hand:2', cardId: nope },
                    requestId,
                    targets: [],
                },
                {
                    command: { type: Command.PAY, playerId: 2, requestId, cardIds: [bankIds[3]] },
                    label: 'Pay',
                    requestId,
                    targets: [{ playerId: 1, zoneId: 'bank:1' }],
                    picks: [{ field: 'cardIds', kind: 'cards', options: bankIds, min: 0, max: 4, minValue: 5 }],
                },
            ]);
            assert.deepEqual(legalMoves(game.getStateForTests(), 1), []);

            sayNo(game, 2, requestId);
            assert.deepEqual(legalMoves(game.getStateForTests(), 1), [
                { command: { type: Command.GIVE_IN, playerId: 1, requestId }, label: 'Accept', requestId, targets: [] },
            ]);
        });

        it('suggests the smallest cards that cover the debt, bank before property', () => {
            const game = buildTestGame({
                hands: { 1: ['DEBT_CALL'] },
                banks: { 2: ['CASH_2', 'CASH_3', 'CASH_4'] },
                collections: { 2: [['PROPERTY_BLUE_1']] },
                drawn: true,
            });
            playDebtCall(game, 2);
            const [two, three] = game.getStateForTests().zones.cardsIn('bank:2');

            const [pay] = movesOf(game, 2, Command.PAY);

            assert.deepEqual(pay.command.cardIds, [two, three]);
            assert.lengthOf(pay.picks[0].options, 4, 'property can pay too');
            expectOk(game.dispatch(pay.command));
        });

        it('lets the author place each card paid in property, then the request closes', () => {
            const game = buildTestGame({
                hands: { 1: ['DEBT_CALL'] },
                collections: { 1: [['PROPERTY_BLUE_2']], 2: [['PROPERTY_BLUE_1']] },
                drawn: true,
            });
            const requestId = playDebtCall(game, 2);
            const blue = game.findCardForTests('collection:2', 'PROPERTY_BLUE_1');
            const [pay] = movesOf(game, 2, Command.PAY);
            assert.deepEqual(pay.command.cardIds, [blue], 'everything, as it falls short');
            expectOk(game.dispatch(pay.command));

            const places = legalMoves(game.getStateForTests(), 1);

            assert.deepEqual(places.map(move => [move.command, move.source, move.targets]), [
                [
                    { type: Command.PLACE_PROPERTY, playerId: 1, requestId, cardId: blue, collectionId: 1 },
                    { zoneId: `pending:${requestId}`, cardId: blue },
                    [{ zoneId: 'collection:1' }],
                ],
                [
                    { type: Command.PLACE_PROPERTY, playerId: 1, requestId, cardId: blue },
                    { zoneId: `pending:${requestId}`, cardId: blue },
                    [{ area: 'newCollection' }],
                ],
            ]);
            expectOk(game.dispatch(places[0].command));
            assert.deepEqual(typesOf(game, 1), [Command.MOVE_PROPERTY, Command.END_TURN], 'back to the action phase');
        });
    });
});
