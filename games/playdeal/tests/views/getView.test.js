import { assert } from 'chai';
import PlayDealGame from '../../src/PlayDealGame.js';
import { CARD_DEFINITIONS } from '../../src/cards/definitions.js';
import { Command } from '../../src/protocol/commands.js';
import { Stage } from '../../src/protocol/stages.js';
import { Phase } from '../../src/rules/phases.js';
import { RequestKind, RequestStatus } from '../../src/state/Request.js';
import { buildTestGame } from '../helpers/buildTestGame.js';
import { expectOk } from '../helpers/expectResult.js';
import { cardsIn } from '../helpers/readState.js';
import { requestOpenedFor, sayNo } from '../helpers/requests.js';

// Every card shown anywhere in a view: { id, key, activeSet } objects, found by walking it.
// Definitions are skipped: they're keyed by card key and hold no card ids.
const shownCards = (value, found = []) => {
    if (Array.isArray(value)) {
        for (const item of value) {
            shownCards(item, found);
        }
        return found;
    }
    if (typeof value !== 'object' || value === null) {
        return found;
    }

    const isCard = 'id' in value && 'key' in value && 'activeSet' in value;
    if (isCard) {
        found.push(value);
        return found;
    }
    for (const [field, child] of Object.entries(value)) {
        if (field !== 'definitions' && field !== 'propertySets') {
            shownCards(child, found);
        }
    }
    return found;
};

const shownCardIds = (view) => {
    return shownCards(view).map(card => card.id);
};

const keysOf = (cards) => {
    return cards.map(card => card.key);
};

describe('getView', () => {
    describe('hidden cards', () => {
        it('shows the viewer their own hand, and only counts other hands and the deck', () => {
            const game = buildTestGame({
                deck: { CASH_5: 3 },
                hands: { 1: ['CASH_1', 'NOPE'], 2: ['BLOCK_PARTY', 'CASH_2', 'CASH_3'] },
            });

            const view = game.getView(1);

            assert.equal(view.viewerId, 1);
            assert.deepEqual(keysOf(view.hand), ['CASH_1', 'NOPE']);
            assert.deepEqual(view.players.map(player => player.handCount), [2, 3]);
            assert.equal(view.deckCount, 3);
            assert.deepEqual(keysOf(game.getView(2).hand), ['BLOCK_PARTY', 'CASH_2', 'CASH_3']);
        });

        it('never holds the id of a card in the deck or in another player\'s hand', () => {
            const game = buildTestGame({
                deck: { CASH_5: 3, NOPE: 2 },
                hands: { 1: ['CASH_1'], 2: ['BLOCK_PARTY', 'CASH_2'] },
                banks: { 1: ['CASH_3'] },
                collections: { 2: [['PROPERTY_BROWN_1']] },
            });
            const hiddenFromPlayer1 = [...cardsIn(game, 'deck'), ...cardsIn(game, 'hand:2')];

            const ids = shownCardIds(game.getView(1));

            for (const hiddenId of hiddenFromPlayer1) {
                assert.notInclude(ids, hiddenId);
            }
            assert.sameMembers(ids, [
                ...cardsIn(game, 'hand:1'),
                ...cardsIn(game, 'bank:1'),
                ...cardsIn(game, 'collection:1'),
            ]);
        });

        it('a spectator sees no hand at all', () => {
            const game = buildTestGame({ hands: { 1: ['CASH_1'], 2: ['CASH_2'] } });

            const view = game.getView(99);

            assert.deepEqual(view.hand, []);
            assert.notInclude(shownCardIds(view), game.findCardForTests('hand:1', 'CASH_1'));
            assert.notInclude(shownCardIds(view), game.findCardForTests('hand:2', 'CASH_2'));
        });
    });

    describe('the table', () => {
        it('shows every bank and collection, with each collection\'s set and wild cards\' active sets', () => {
            const game = buildTestGame({
                banks: { 2: ['CASH_2', 'CASH_5'] },
                collections: {
                    1: [['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2'], ['WILD_PROPERTY_RED_YELLOW']],
                },
                drawn: true,
            });
            const wild = game.findCardForTests('collection:2', 'WILD_PROPERTY_RED_YELLOW');
            expectOk(game.dispatch({ type: Command.FLIP_WILD, playerId: 1, cardId: wild }));

            const view = game.getView(2);
            const [player1, player2] = view.players;

            assert.deepEqual(keysOf(player2.bank), ['CASH_2', 'CASH_5']);
            assert.deepEqual(player1.collections.map(collection => collection.id), [1, 2]);
            assert.equal(player1.collections[0].set, 'brown');
            assert.isTrue(player1.collections[0].isComplete);
            assert.deepEqual(player1.collections[1].cards, [
                { id: wild, key: 'WILD_PROPERTY_RED_YELLOW', activeSet: 'yellow' },
            ]);
            assert.equal(player1.collections[1].set, 'yellow');
            assert.isFalse(player1.collections[1].isComplete);
        });

        it('shows the played piles, bottom first, and a null activeSet for cards that aren\'t properties', () => {
            const game = buildTestGame({
                hands: { 1: ['DEBT_CALL', ...Array(8).fill('CASH_1')] },
                drawn: true,
            });
            const debtCall = game.findCardForTests('hand:1', 'DEBT_CALL');
            expectOk(game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId: debtCall, targetPlayerId: 2 }));
            expectOk(game.dispatch({ type: Command.PAY, playerId: 2, requestId: 1, cardIds: [] }));
            expectOk(game.dispatch({ type: Command.END_TURN, playerId: 1 }));
            const cash = game.findCardForTests('hand:1', 'CASH_1');
            expectOk(game.dispatch({ type: Command.DISCARD, playerId: 1, cardIds: [cash] }));

            const view = game.getView(2);

            assert.deepEqual(view.active, [{ id: debtCall, key: 'DEBT_CALL', activeSet: null }]);
            assert.deepEqual(view.discard, [{ id: cash, key: 'CASH_1', activeSet: null }]);
        });

        it('shows the cards waiting in a request\'s pending zone', () => {
            const game = buildTestGame({
                hands: { 1: ['BLOCK_PARTY'] },
                collections: { 2: [['PROPERTY_BLUE_1']] },
                drawn: true,
            });
            const blockParty = game.findCardForTests('hand:1', 'BLOCK_PARTY');
            const played = expectOk(game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId: blockParty }));
            const requestId = requestOpenedFor(played, 2);
            const blue = game.findCardForTests('collection:1', 'PROPERTY_BLUE_1');
            expectOk(game.dispatch({ type: Command.PAY, playerId: 2, requestId, cardIds: [blue] }));

            const view = game.getView(2);

            assert.deepEqual(view.pending, [
                { requestId, cards: [{ id: blue, key: 'PROPERTY_BLUE_1', activeSet: 'blue' }] },
            ]);
            assert.deepEqual(view.players[1].collections, [], 'the emptied collection is gone');
        });
    });

    describe('requests, turn and status', () => {
        it('shows each request with its "No" chain and who must answer next', () => {
            const game = buildTestGame({
                hands: { 1: ['BLOCK_PARTY'], 2: ['NOPE'] },
                drawn: true,
            });
            const blockParty = game.findCardForTests('hand:1', 'BLOCK_PARTY');
            const played = expectOk(game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId: blockParty }));
            const requestId = requestOpenedFor(played, 2);
            sayNo(game, 2, requestId);

            const view = game.getView(1);

            assert.deepEqual(view.requests, [{
                id: requestId,
                kind: RequestKind.PAY_VALUE,
                authorId: 1,
                targetId: 2,
                sourceCardId: blockParty,
                payload: { amount: 2 },
                contestable: true,
                noChain: [2],
                status: RequestStatus.OPEN,
                respondentId: 1,
                allowedResponses: [Command.GIVE_IN],
            }]);
            assert.equal(view.turn.phase, Phase.RESPONSES);
            assert.deepEqual(game.getView(2).requests[0].allowedResponses, [], 'only for whoever must answer');
        });

        it('shows the turn with its current phase, and the status', () => {
            const game = buildTestGame({ deck: { CASH_1: 4 } });
            expectOk(game.dispatch({ type: Command.DRAW_CARDS, playerId: 1 }));

            const view = game.getView(2);

            assert.deepEqual(view.turn, {
                playerId: 1,
                hasDrawn: true,
                actionsUsed: 0,
                wantsToEnd: false,
                phase: Phase.ACTION,
            });
            assert.deepEqual(view.status, { stage: Stage.PLAYING, winnerId: null });
        });

        it('has no turn in the lobby', () => {
            const game = new PlayDealGame({ seed: 'lobby' });
            expectOk(game.dispatch({ type: Command.JOIN_GAME }));

            const view = game.getView(1);

            assert.isNull(view.turn);
            assert.equal(view.status.stage, Stage.LOBBY);
            assert.deepEqual(view.players, [{ id: 1, handCount: 0, bank: [], collections: [] }]);
        });
    });

    describe('definitions and safety', () => {
        it('includes the definitions of the cards in the game, and the settings', () => {
            const game = buildTestGame({ hands: { 1: ['CASH_1', 'NOPE'] } });

            const view = game.getView(1);

            assert.sameMembers(Object.keys(view.definitions), ['CASH_1', 'NOPE']);
            assert.deepEqual(view.definitions.NOPE, CARD_DEFINITIONS.NOPE);
            assert.equal(view.settings.maxHandSize, 7);
            assert.property(view.propertySets, 'brown');
        });

        it('is plain data: it survives JSON and changing it doesn\'t change the game', () => {
            const game = buildTestGame({
                hands: { 1: ['BLOCK_PARTY'] },
                collections: { 1: [['PROPERTY_BROWN_1']] },
                drawn: true,
            });
            const blockParty = game.findCardForTests('hand:1', 'BLOCK_PARTY');
            expectOk(game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId: blockParty }));
            const view = game.getView(1);

            assert.deepEqual(JSON.parse(JSON.stringify(view)), view);

            view.players[0].collections[0].cards[0].activeSet = 'blue';
            view.requests[0].payload.amount = 100;
            view.definitions.BLOCK_PARTY.value = 100;
            view.turn.actionsUsed = 3;

            assert.deepEqual(game.getView(1).players[0].collections[0].cards[0].activeSet, 'brown');
            assert.equal(game.getView(1).requests[0].payload.amount, 2);
            assert.notEqual(CARD_DEFINITIONS.BLOCK_PARTY.value, 100);
            assert.equal(game.getView(1).turn.actionsUsed, 1);
        });
    });
});
