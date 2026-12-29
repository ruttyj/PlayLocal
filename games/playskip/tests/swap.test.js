import { assert } from 'chai';
import { GameRuntime } from '@play/core';
import { playSkip, PlaySkipErrors } from '../src/index.js';
import {
    askUndo,
    discard,
    emptyZoneForTests,
    endTurn,
    expectOk,
    expectRefused,
    moveCardForTests,
    playCard,
    setHandForTests,
    startPlaySkip,
} from './helpers.js';

const options = {
    stockSize: 2,
    stepCards: true,
    deck: { ...playSkip.defaultOptions.deck, SWAP: 8 },
};

const playSwap = (runtime, cardId, playerId = 1) => {
    return runtime.dispatch({ type: 'playSwap', playerId, cardId });
};

const finishSwap = (runtime, swapCardId, cardIds, playerId = 1) => {
    return runtime.dispatch({ type: 'finishSwap', playerId, swapCardId, cardIds });
};

describe('PlaySkip Swap', () => {
    it('only adds the Action pile for positive counts in the deck being dealt', () => {
        const enabled = startPlaySkip({ options }).view(1);
        assert.deepEqual(enabled.zones.action, { count: 0, top: null });
        assert.lengthOf(enabled.buildPiles, 4);
        assert.deepEqual(enabled.definitions.SWAP.tags, ['action']);
        assert.equal(enabled.zones.deck.count, 180 + 8 - 4 - 5);

        const withoutSwaps = { ...options, deck: { ...options.deck, SWAP: 0 } };
        for (const config of [withoutSwaps, { ...options, stepCards: false }, {}]) {
            const view = startPlaySkip({ options: config }).view(1);
            assert.notProperty(view.zones, 'action');
            assert.notProperty(view.definitions, 'SWAP');
        }
        for (const SWAP of [-1, 1.5, '2', 821]) {
            const invalid = { ...options, deck: { ...options.deck, SWAP } };
            assert.throws(() => startPlaySkip({ options: invalid }), /Bad options/);
        }
    });

    it('draws exactly the chosen number first, preserves the other cards and keeps the turn', () => {
        const runtime = startPlaySkip({ options });
        const [swap, first, kept, last] = setHandForTests(runtime, 1, ['SWAP', 'NUMBER_6', 'NUMBER_1', 'PLUS_2']);
        const { zones } = runtime.getStateForTests();
        const before = zones.cardsIn('deck');
        const drawn = before.slice(-2).reverse();
        const moves = runtime.legalMoves(1).filter(move => move.command.type === 'playSwap');
        assert.deepInclude(moves[0].source, { zoneId: 'hand:1', cardId: swap });
        assert.deepEqual(moves[0].targets, [{ zoneId: 'action' }]);
        expectOk(runtime.dispatch(moves[0].command));

        assert.deepEqual(runtime.view(2).zones.action.top, { id: swap, key: 'SWAP' });
        assert.deepEqual(runtime.view(1).turn, { playerId: 1, phase: 'swap' });
        assert.deepEqual(runtime.legalMoves(2), []);
        assert.deepEqual(runtime.legalActions(1), ['finishSwap']);
        const [move] = runtime.legalMoves(1);
        assert.deepEqual(move.picks, [{ field: 'cardIds', kind: 'cards', options: [first, kept, last], min: 0, max: 3 }]);

        const { events } = expectOk(runtime.dispatch({ ...move.command, cardIds: [last, first] }));
        assert.deepEqual(zones.cardsIn('hand:1'), [kept, ...drawn]);
        assert.sameMembers(zones.cardsIn('deck'), [...before.slice(0, -2), first, last, swap]);
        assert.deepEqual(runtime.view(2).zones.action, { count: 0, top: null });
        assert.deepEqual(runtime.view(2).zones['hand:1'], { count: 3 });
        const otherMoves = playSkip.redactEvents(events, 2).filter(event => event.type === 'cardMoved');
        assert.deepEqual(otherMoves.map(event => event.cardId), [null, null, null, null, swap]);
        assert.deepInclude(otherMoves.at(-1), { from: 'action', to: 'deck' });
        assert.deepEqual(runtime.view(1).turn, { playerId: 1, phase: 'play' });
        expectOk(playCard(runtime, 1, kept, 1));
    });

    it('rejects invalid plays, stale replies and invalid selections without moving cards', () => {
        const runtime = startPlaySkip({ options });
        const [swap, one, other] = setHandForTests(runtime, 1, ['SWAP', 'NUMBER_1', 'SWAP']);
        const [foreign] = setHandForTests(runtime, 2, ['SWAP']);
        const { CARD_CANT_DO_THAT, CARD_NOT_THERE, NOT_YOUR_TURN, WRONG_PHASE, BAD_COMMAND, REQUEST_NOT_OPEN } = PlaySkipErrors;
        expectRefused(playCard(runtime, 1, swap, 1), CARD_CANT_DO_THAT);
        expectRefused(playSwap(runtime, one), CARD_CANT_DO_THAT);
        expectRefused(playSwap(runtime, foreign), CARD_NOT_THERE);
        expectRefused(playSwap(runtime, foreign, 2), NOT_YOUR_TURN);
        expectRefused(finishSwap(runtime, swap, [one]), WRONG_PHASE);
        expectOk(playSwap(runtime, swap));

        const before = runtime.view(1);
        expectRefused(playCard(runtime, 1, one, 1), WRONG_PHASE);
        expectRefused(playSwap(runtime, other), WRONG_PHASE);
        expectRefused(discard(runtime, 1, one, 1), WRONG_PHASE);
        expectRefused(askUndo(runtime, 1), WRONG_PHASE);
        expectRefused(finishSwap(runtime, swap, [foreign], 2), NOT_YOUR_TURN);
        expectRefused(finishSwap(runtime, other, [one]), REQUEST_NOT_OPEN);
        expectRefused(finishSwap(runtime, swap, [foreign]), CARD_NOT_THERE);
        expectRefused(finishSwap(runtime, swap, [swap]), CARD_NOT_THERE);
        expectRefused(finishSwap(runtime, swap, [one, one]), BAD_COMMAND);
        expectRefused(finishSwap(runtime, swap, 'all'), BAD_COMMAND);
        assert.deepEqual(runtime.view(1), before);
        expectOk(finishSwap(runtime, swap, [one, other]));
        assert.equal(runtime.view(1).zones['hand:1'].count, 2);
        expectRefused(finishSwap(runtime, swap, []), WRONG_PHASE);
    });

    it('allows keeping every card and closes any earlier undo request', () => {
        const runtime = startPlaySkip({ options });
        const [one, swap, kept] = setHandForTests(runtime, 1, ['NUMBER_1', 'SWAP', 'NUMBER_2']);
        expectOk(playCard(runtime, 1, one, 1));
        expectOk(askUndo(runtime, 1));
        expectOk(playSwap(runtime, swap));
        assert.isNull(runtime.view(2).undoRequest);
        const [move] = runtime.legalMoves(1);
        expectOk(runtime.dispatch(move.command));
        const { zones } = runtime.getStateForTests();
        assert.deepEqual(zones.cardsIn('hand:1'), [kept]);
        assert.equal(zones.whereIs(swap), 'deck');
        expectRefused(askUndo(runtime, 1), PlaySkipErrors.NOTHING_TO_UNDO);
    });

    it('limits the selection to available draws and skips the choice with an empty deck', () => {
        const runtime = startPlaySkip({ options });
        const [swap, first, last] = setHandForTests(runtime, 1, ['SWAP', 'NUMBER_5', 'NUMBER_6']);
        emptyZoneForTests(runtime, 'deck', 'discard:2:1');
        const onlyDraw = moveCardForTests(runtime, 'NUMBER_2', 'discard:2:1', 'deck');
        expectOk(playSwap(runtime, swap));
        assert.equal(runtime.legalMoves(1)[0].picks[0].max, 1);
        expectRefused(finishSwap(runtime, swap, [first, last]), PlaySkipErrors.BAD_COMMAND);
        expectOk(finishSwap(runtime, swap, [first]));
        assert.deepEqual(runtime.getStateForTests().zones.cardsIn('hand:1'), [last, onlyDraw]);

        emptyZoneForTests(runtime, 'deck', 'discard:2:1');
        const second = moveCardForTests(runtime, 'SWAP', 'discard:2:1', 'discard:1:1');
        expectOk(playSwap(runtime, second));
        assert.deepEqual(runtime.view(1).turn, { playerId: 1, phase: 'play' });
        assert.deepEqual(runtime.getStateForTests().zones.cardsIn('deck'), [second]);
    });

    it('refills an emptied hand normally and wins immediately on the last stock card', () => {
        const runtime = startPlaySkip({ options });
        const [swap] = setHandForTests(runtime, 1, ['SWAP']);
        expectOk(playSwap(runtime, swap));
        assert.equal(runtime.view(1).zones['hand:1'].count, 5);
        assert.equal(runtime.view(1).turn.phase, 'play');
        assert.equal(runtime.getStateForTests().zones.whereIs(swap), 'deck');

        emptyZoneForTests(runtime, 'stock:1', 'deck');
        const final = moveCardForTests(runtime, 'SWAP', 'deck', 'stock:1');
        expectOk(playSwap(runtime, final));
        assert.deepEqual(runtime.outcome().winners, [1]);
        assert.equal(runtime.getStateForTests().zones.whereIs(final), 'action');
        assert.deepEqual(runtime.legalMoves(1), []);
    });

    describe('when only Swaps are left to draw', () => {
        // Nobody can build, and the deck and the hands hold nothing but one Swap, in player 1's hand.
        const startWithOneSwapLeft = () => {
            const runtime = startPlaySkip({ options });
            const [swap] = setHandForTests(runtime, 1, ['SWAP']);
            emptyZoneForTests(runtime, 'hand:2', 'discard:2:1');
            emptyZoneForTests(runtime, 'deck', 'discard:2:1');
            for (const zoneId of ['stock:1', 'stock:2', 'discard:2:1']) {
                moveCardForTests(runtime, 'NUMBER_12', 'discard:2:1', zoneId);
            }
            runtime.getStateForTests().turn.madeProgress = false;
            return { runtime, swap };
        };

        it('blocks the match after a round of passing the Swap on', () => {
            const { runtime, swap } = startWithOneSwapLeft();
            expectOk(playSwap(runtime, swap));
            expectOk(endTurn(runtime, 1));
            assert.deepEqual(runtime.getStateForTests().zones.cardsIn('hand:2'), [swap]);

            expectOk(playSwap(runtime, swap, 2));
            const { events } = expectOk(endTurn(runtime, 2));

            assert.deepInclude(events, { type: 'gameBlocked' });
        });

        it('keeps going when the round put another card in the deck', () => {
            const { runtime, swap } = startWithOneSwapLeft();
            moveCardForTests(runtime, 'NUMBER_12', 'discard:2:1', 'hand:1');
            const other = moveCardForTests(runtime, 'SWAP', 'discard:2:1', 'deck');
            expectOk(playSwap(runtime, swap));
            const [move] = runtime.legalMoves(1);
            expectOk(runtime.dispatch({ ...move.command, cardIds: move.picks[0].options }));
            runtime.getStateForTests().turnsWithoutProgress = 1;

            expectOk(discard(runtime, 1, other, 1));

            assert.isNull(runtime.outcome());
        });
    });

    it('restores an open choice and replays a stock Swap deterministically', () => {
        const deck = Object.fromEntries(Object.keys(options.deck).map(key => [key, 0]));
        const runtime = startPlaySkip({ options: { ...options, deck: { ...deck, SWAP: 20 } } });
        const stockPlay = runtime.legalMoves(1).find(move => move.source?.zoneId === 'stock:1');
        expectOk(runtime.dispatch(stockPlay.command));
        const resumed = GameRuntime.load(playSkip, runtime.save());
        assert.deepEqual(resumed.legalMoves(1), runtime.legalMoves(1));
        const [move] = resumed.legalMoves(1);
        expectOk(resumed.dispatch({ ...move.command, cardIds: move.picks[0].options }));
        const replayed = GameRuntime.load(playSkip, resumed.save());
        assert.deepEqual(replayed.view(1), resumed.view(1));
        assert.deepEqual(replayed.getStateForTests().zones.cardsIn('deck'), resumed.getStateForTests().zones.cardsIn('deck'));
    });
});
