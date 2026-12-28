import { assert } from 'chai';
import { CoreEvent } from '@play/core';
import { playRandomMoves } from '@play/core/testing';
import { playSkip, PlaySkipErrors } from '../src/index.js';
import {
    startPlaySkip,
    moveCardForTests,
    emptyZoneForTests,
    setHandForTests,
    buildPileForTests,
    playCard,
    discard,
    endTurn,
    askUndo,
    answerUndo,
    expectOk,
    expectRefused,
} from './helpers.js';

// A bare state for asking the phase machine about one moment of a turn.
const stateIn = (turn) => {
    return { winnerId: null, isBlocked: false, turn: { playerId: 1, swapCardId: null, ...turn } };
};

// Leaves nothing to draw, empties every hand and tops every stock pile and the one non-empty
// discard pile with a 12, so no one can draw or build again. The first player's opening draw
// no longer counts, as the table was arranged after it.
const blockTable = (runtime, players) => {
    const pileOfTheRest = 'discard:1:4';
    emptyZoneForTests(runtime, 'deck', pileOfTheRest);
    for (const playerId of players) {
        emptyZoneForTests(runtime, `hand:${playerId}`, pileOfTheRest);
        moveCardForTests(runtime, 'NUMBER_12', pileOfTheRest, `stock:${playerId}`);
    }
    moveCardForTests(runtime, 'NUMBER_12', pileOfTheRest, pileOfTheRest);
    runtime.getStateForTests().turn.madeProgress = false;
};

describe('PlaySkip: turns', () => {
    describe('discarding ends the turn', () => {
        it('puts the hand card on the chosen discard pile and passes the turn on', () => {
            const runtime = startPlaySkip();
            const [seven] = setHandForTests(runtime, 1, ['NUMBER_7', 'NUMBER_3']);

            const result = expectOk(discard(runtime, 1, seven, 3));

            const view = runtime.view(2);
            assert.deepEqual(view.zones['discard:1:3'].cards, [{ id: seven, key: 'NUMBER_7' }]);
            assert.deepEqual(view.turn, { playerId: 2, phase: 'play' });
            assert.deepInclude(result.events, { type: 'turnStarted', playerId: 2 });
            assert.deepInclude(result.events, { type: CoreEvent.PHASE_CHANGED, playerId: 2, phase: 'play' });
        });

        it('takes any hand card, special cards included, onto any of the four piles, stacking them', () => {
            const runtime = startPlaySkip();
            const [plusOne, five] = setHandForTests(runtime, 1, ['PLUS_1', 'NUMBER_5']);
            moveCardForTests(runtime, 'NUMBER_2', 'deck', 'discard:1:4');

            expectOk(discard(runtime, 1, plusOne, 4));

            const pile = runtime.view(2).zones['discard:1:4'].cards;
            assert.lengthOf(pile, 2);
            assert.deepEqual(pile[1], { id: plusOne, key: 'PLUS_1', playedAs: null });
            assert.equal(runtime.getStateForTests().zones.whereIs(five), 'hand:1');
        });

        it('fills the next player\'s hand to five at the start of their turn', () => {
            const runtime = startPlaySkip();
            const [first] = setHandForTests(runtime, 1, ['NUMBER_7']);
            setHandForTests(runtime, 2, ['NUMBER_8', 'NUMBER_9', 'NUMBER_10']);

            const result = expectOk(discard(runtime, 1, first, 1));

            assert.lengthOf(runtime.view(2).zones['hand:2'].cards, 5);
            const drawn = result.events.filter(event => event.type === CoreEvent.CARD_MOVED && event.to === 'hand:2');
            assert.lengthOf(drawn, 2);
        });

        it('goes round the table in seat order and back to the first player', () => {
            const runtime = startPlaySkip({ players: [1, 2, 3] });

            for (const playerId of [1, 2, 3]) {
                const card = runtime.view(playerId).zones[`hand:${playerId}`].cards[0];
                expectOk(discard(runtime, playerId, card.id, 1));
            }

            assert.deepEqual(runtime.view(1).turn, { playerId: 1, phase: 'play' });
            assert.lengthOf(runtime.view(1).zones['hand:1'].cards, 5);
        });

        it('refuses a card that isn\'t in the hand, even the player\'s own stock or discard top', () => {
            const runtime = startPlaySkip();
            const stockTop = runtime.getStateForTests().zones.topCard('stock:1');
            const discardTop = moveCardForTests(runtime, 'NUMBER_4', 'deck', 'discard:1:2');
            const theirs = moveCardForTests(runtime, 'NUMBER_4', 'deck', 'hand:2');

            for (const cardId of [stockTop, discardTop, theirs, 999]) {
                expectRefused(discard(runtime, 1, cardId, 1), PlaySkipErrors.CARD_NOT_THERE);
            }
        });

        it('refuses a discard pile that isn\'t 1 to 4', () => {
            const runtime = startPlaySkip();
            const [card] = setHandForTests(runtime, 1, ['NUMBER_4']);

            for (const discardPile of [0, 5, 2.5, '1', undefined]) {
                expectRefused(discard(runtime, 1, card, discardPile), PlaySkipErrors.BAD_TARGET);
            }
        });

        it('refuses a player whose turn it isn\'t', () => {
            const runtime = startPlaySkip();
            const theirs = moveCardForTests(runtime, 'NUMBER_4', 'deck', 'hand:2');

            expectRefused(discard(runtime, 2, theirs, 1), PlaySkipErrors.NOT_YOUR_TURN);
        });
    });

    describe('ending a turn with an empty hand', () => {
        it('refuses to end the turn while the player holds cards', () => {
            const runtime = startPlaySkip();

            expectRefused(endTurn(runtime, 1), PlaySkipErrors.HAND_NOT_EMPTY);
            expectRefused(endTurn(runtime, 2), PlaySkipErrors.NOT_YOUR_TURN);
        });

        it('lets a player whose hand is empty and can\'t be refilled end the turn', () => {
            const runtime = startPlaySkip();
            emptyZoneForTests(runtime, 'hand:1', 'discard:2:1');
            emptyZoneForTests(runtime, 'deck', 'discard:2:2');

            expectOk(endTurn(runtime, 1));

            assert.deepEqual(runtime.view(1).turn, { playerId: 2, phase: 'play' });
        });
    });

    describe('legal moves', () => {
        it('offers each playable card onto each build pile it fits, from wherever it is', () => {
            const runtime = startPlaySkip();
            moveCardForTests(runtime, 'NUMBER_9', 'deck', 'stock:1');
            setHandForTests(runtime, 1, ['NUMBER_5']);
            buildPileForTests(runtime, 3, 4);
            const one = moveCardForTests(runtime, 'NUMBER_1', 'deck', 'discard:1:2');
            const five = runtime.view(1).zones['hand:1'].cards[0].id;

            const plays = runtime.legalMoves(1).filter(move => move.command.type === 'playCard');

            assert.deepEqual(plays.map(move => [move.source, move.targets]), [
                [{ zoneId: 'hand:1', cardId: five }, [{ zoneId: 'build:3' }]],
                [{ zoneId: 'discard:1:2', cardId: one }, [{ zoneId: 'build:1' }]],
                [{ zoneId: 'discard:1:2', cardId: one }, [{ zoneId: 'build:2' }]],
                [{ zoneId: 'discard:1:2', cardId: one }, [{ zoneId: 'build:4' }]],
            ]);
            assert.deepEqual(plays[0].command, { type: 'playCard', playerId: 1, cardId: five, buildPile: 3 });
        });

        it('offers each hand card onto each of the player\'s discard piles', () => {
            const runtime = startPlaySkip();
            moveCardForTests(runtime, 'NUMBER_9', 'deck', 'stock:1');
            const [five] = setHandForTests(runtime, 1, ['NUMBER_5']);

            const discards = runtime.legalMoves(1).filter(move => move.command.type === 'discard');

            assert.lengthOf(discards, 4);
            assert.deepEqual(discards[1], {
                command: { type: 'discard', playerId: 1, cardId: five, discardPile: 2 },
                label: 'Discard',
                source: { zoneId: 'hand:1', cardId: five },
                targets: [{ zoneId: 'discard:1:2' }],
            });
        });

        it('offers endTurn instead of discards with an empty hand, and nothing to the others', () => {
            const runtime = startPlaySkip();
            moveCardForTests(runtime, 'NUMBER_9', 'deck', 'stock:1');
            emptyZoneForTests(runtime, 'hand:1', 'deck');

            assert.deepEqual(runtime.legalMoves(1), [
                { command: { type: 'endTurn', playerId: 1 }, label: 'End turn', targets: [] },
            ]);
            assert.deepEqual(runtime.legalMoves(2), []);
        });

        it('every move offered in seeded matches dispatches', () => {
            for (const seed of ['a', 'b', 'c']) {
                const match = { players: [1, 2, 3], seed, options: { stockSize: 5 } };
                playRandomMoves(playSkip, match, { maxCommands: 250, replayEvery: 50 });
            }
        });
    });

    describe('legal actions', () => {
        it('offers discard, and playCard only when something fits', () => {
            const runtime = startPlaySkip();
            moveCardForTests(runtime, 'NUMBER_9', 'deck', 'stock:1');
            setHandForTests(runtime, 1, ['NUMBER_5', 'NUMBER_6']);
            assert.deepEqual(runtime.legalActions(1), ['discard']);

            moveCardForTests(runtime, 'NUMBER_1', 'deck', 'discard:1:2');
            assert.deepEqual(runtime.legalActions(1), ['playCard', 'discard']);
        });

        it('offers nothing to anyone whose turn it isn\'t', () => {
            const runtime = startPlaySkip({ players: [1, 2, 3] });

            assert.deepEqual(runtime.legalActions(2), []);
            assert.deepEqual(runtime.legalActions(3), []);
        });

        it('offers only endTurn with an empty hand and nothing that fits', () => {
            const runtime = startPlaySkip();
            moveCardForTests(runtime, 'NUMBER_9', 'deck', 'stock:1');
            emptyZoneForTests(runtime, 'hand:1', 'deck');

            assert.deepEqual(runtime.legalActions(1), ['endTurn']);
        });

        it('lets players act only in the play phase: draw and done pass by on their own', () => {
            assert.deepEqual(playSkip.phases.allowedActions(stateIn({ hasDrawn: false, isOver: false })), []);
            assert.deepEqual(
                playSkip.phases.allowedActions(stateIn({ hasDrawn: true, isOver: false })),
                ['playCard', 'playSwap', 'discard', 'endTurn', 'askUndo', 'answerUndo'],
            );
            assert.deepEqual(playSkip.phases.allowedActions(stateIn({ hasDrawn: true, isOver: true })), []);
        });
    });

    describe('a blocked match', () => {
        it('ends when a whole round passes with no one drawing or building', () => {
            const runtime = startPlaySkip({ players: [1, 2, 3], options: { stockSize: 4 } });
            emptyZoneForTests(runtime, 'stock:3', 'deck');
            blockTable(runtime, [1, 2, 3]);

            expectOk(endTurn(runtime, 1));
            expectOk(endTurn(runtime, 2));
            assert.isNull(runtime.outcome());
            const result = expectOk(endTurn(runtime, 3));

            assert.deepInclude(result.events, { type: 'gameBlocked' });
            assert.deepEqual(runtime.outcome(), { winners: [3], scores: { 1: 5, 2: 5, 3: 1 } });
            assert.deepEqual(runtime.view(1).outcome, runtime.outcome());
            assert.isNull(runtime.view(1).turn.phase);
            assert.deepEqual(runtime.legalActions(1), []);
            expectRefused(endTurn(runtime, 1), PlaySkipErrors.GAME_OVER);
        });

        it('shares the win between everyone with the fewest stock cards left', () => {
            const runtime = startPlaySkip({ options: { stockSize: 3 } });
            blockTable(runtime, [1, 2]);

            expectOk(endTurn(runtime, 1));
            expectOk(endTurn(runtime, 2));

            assert.deepEqual(runtime.outcome(), { winners: [1, 2], scores: { 1: 4, 2: 4 } });
        });

        it('keeps going while anyone still builds', () => {
            const runtime = startPlaySkip({ options: { stockSize: 3 } });
            blockTable(runtime, [1, 2]);
            const one = moveCardForTests(runtime, 'NUMBER_1', 'discard:1:4', 'discard:2:3');

            expectOk(endTurn(runtime, 1));
            expectOk(playCard(runtime, 2, one, 1));
            expectOk(endTurn(runtime, 2));
            expectOk(endTurn(runtime, 1));

            assert.isNull(runtime.outcome());
            expectOk(endTurn(runtime, 2));
            assert.isNotNull(runtime.outcome());
        });

        it('ends all the same when the only card built was taken back', () => {
            const runtime = startPlaySkip({ options: { stockSize: 3 } });
            blockTable(runtime, [1, 2]);
            const one = moveCardForTests(runtime, 'NUMBER_1', 'discard:1:4', 'discard:1:2');

            expectOk(playCard(runtime, 1, one, 1));
            expectOk(askUndo(runtime, 1));
            expectOk(answerUndo(runtime, 2, true));
            expectOk(endTurn(runtime, 1));
            expectOk(endTurn(runtime, 2));

            assert.isNotNull(runtime.outcome());
        });

        it('leaves no request to take a play back open', () => {
            const runtime = startPlaySkip({ options: { stockSize: 3 } });
            blockTable(runtime, [1, 2]);
            const one = moveCardForTests(runtime, 'NUMBER_1', 'discard:1:4', 'discard:1:2');
            expectOk(playCard(runtime, 1, one, 1));
            // As if the round had been idle but for this play.
            runtime.getStateForTests().turn.madeProgress = false;
            runtime.getStateForTests().turnsWithoutProgress = 1;
            expectOk(askUndo(runtime, 1));

            expectOk(endTurn(runtime, 1));

            assert.isNotNull(runtime.outcome());
            assert.isNull(runtime.view(2).undoRequest);
            assert.deepEqual(runtime.legalMoves(2), []);
        });
    });
});
