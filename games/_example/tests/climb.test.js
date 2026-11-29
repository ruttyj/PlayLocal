import { assert } from 'chai';
import { GameRuntime, CoreErrors, CoreEvent } from '@play/core';
import { climb } from '../src/index.js';

const startClimb = (overrides = {}) => {
    return GameRuntime.create(climb, { players: [1, 2], seed: 'climb', ...overrides });
};

// Moves the first card with this key found in fromZoneId on top of toZoneId, skipping the
// rules (test setup only). Returns its id.
const moveCardForTests = (runtime, key, fromZoneId, toZoneId) => {
    const state = runtime.getStateForTests();
    for (const cardId of state.zones.cardsIn(fromZoneId)) {
        if (state.cards.get(cardId).key === key) {
            state.zones.move(cardId, toZoneId, { emit() {} });
            return cardId;
        }
    }
    throw new Error(`No ${key} in ${fromZoneId}`);
};

const play = (runtime, playerId, cardId) => {
    return runtime.dispatch({ type: 'play', playerId, cardId });
};

const expectOk = (result) => {
    assert.isTrue(result.ok, JSON.stringify(result.error));
    return result;
};

// Every card id shown anywhere in a view, found by walking it.
const shownCardIds = (value, found = []) => {
    if (Array.isArray(value)) {
        value.forEach(item => shownCardIds(item, found));
        return found;
    }
    if (typeof value !== 'object' || value === null) {
        return found;
    }
    if ('id' in value && 'key' in value) {
        found.push(value.id);
        return found;
    }
    for (const [field, child] of Object.entries(value)) {
        if (field !== 'definitions') {
            shownCardIds(child, found);
        }
    }
    return found;
};

describe('Climb (the example game)', () => {
    describe('setup', () => {
        it('deals each stock pile and fills the first player\'s hand', () => {
            const view = startClimb({ options: { stockSize: 4 } }).view(1);

            assert.equal(view.zones['stock:1'].count, 4);
            assert.equal(view.zones['stock:2'].count, 4);
            assert.lengthOf(view.zones['hand:1'].cards, 3);
            assert.deepEqual(view.zones['hand:2'], { count: 0 });
            assert.equal(view.zones.deck.count, 42 - 8 - 3);
            assert.deepEqual(view.turn, { playerId: 1, hasDrawn: true, isOver: false, phase: 'play' });
        });

        it('refuses a stock size the deck can\'t deal', () => {
            assert.throws(() => startClimb({ options: { stockSize: 6 } }), /stockSize/);
        });
    });

    describe('views', () => {
        it('shows your hand, the top of each stock pile and the build pile, and nothing hidden', () => {
            const runtime = startClimb();
            const state = runtime.getStateForTests();
            const view = runtime.view(2);

            const visibleIds = [
                ...state.zones.cardsIn('hand:2'),
                state.zones.topCard('stock:1'),
                state.zones.topCard('stock:2'),
            ];
            assert.sameMembers(shownCardIds(view), visibleIds);
            assert.deepEqual(view.zones['hand:1'], { count: 3 });
            assert.equal(view.zones['stock:1'].top.id, state.zones.topCard('stock:1'));
        });

        it('shows what a wild on the build pile counts as', () => {
            const runtime = startClimb();
            moveCardForTests(runtime, 'ONE', 'deck', 'build');
            const wild = moveCardForTests(runtime, 'WILD', 'deck', 'hand:1');

            expectOk(play(runtime, 1, wild));

            const build = runtime.view(2).zones.build.cards;
            assert.deepEqual(build[1], { id: wild, key: 'WILD', playedAs: 2 });
        });
    });

    describe('playing', () => {
        it('plays a card from the hand that fits the build pile', () => {
            const runtime = startClimb();
            const one = moveCardForTests(runtime, 'ONE', 'deck', 'hand:1');

            const result = expectOk(play(runtime, 1, one));

            assert.deepEqual(result.events, [{ type: CoreEvent.CARD_MOVED, cardId: one, from: 'hand:1', to: 'build' }]);
            assert.equal(runtime.view(1).neededNumber, 2);
        });

        it('plays the top of the stock pile, and only the top', () => {
            const runtime = startClimb();
            const buried = moveCardForTests(runtime, 'ONE', 'deck', 'stock:1');
            const top = moveCardForTests(runtime, 'WILD', 'deck', 'stock:1');

            assert.equal(play(runtime, 1, buried).error.code, CoreErrors.CARD_NOT_THERE);
            expectOk(play(runtime, 1, top));
        });

        it('refuses a card that doesn\'t fit, someone else\'s card, and a player out of turn', () => {
            const runtime = startClimb();
            const two = moveCardForTests(runtime, 'TWO', 'deck', 'hand:1');
            const othersOne = moveCardForTests(runtime, 'ONE', 'deck', 'hand:2');

            assert.equal(play(runtime, 1, two).error.code, CoreErrors.CARD_CANT_DO_THAT);
            assert.equal(play(runtime, 1, othersOne).error.code, CoreErrors.CARD_NOT_THERE);
            assert.equal(play(runtime, 2, othersOne).error.code, CoreErrors.NOT_YOUR_TURN);
        });

        it('sets a full build pile aside face down, and the wilds in it forget their number', () => {
            const runtime = startClimb();
            for (const key of ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE']) {
                moveCardForTests(runtime, key, 'deck', 'build');
            }
            const wild = moveCardForTests(runtime, 'WILD', 'deck', 'hand:1');

            const result = expectOk(play(runtime, 1, wild));

            const view = runtime.view(2);
            assert.deepEqual(view.zones.build, { count: 0, cards: [] });
            assert.deepEqual(view.zones.spent, { count: 6 });
            assert.isNull(runtime.getStateForTests().cards.get(wild).state.playedAs);
            assert.deepInclude(result.events, { type: 'buildCleared' });
        });
    });

    describe('turns', () => {
        it('ending the turn passes it on and fills the next hand, which only its owner sees', () => {
            const runtime = startClimb();

            const result = expectOk(runtime.dispatch({ type: 'endTurn', playerId: 1 }));

            assert.lengthOf(runtime.view(2).zones['hand:2'].cards, 3);
            assert.deepInclude(result.events, { type: CoreEvent.PHASE_CHANGED, playerId: 2, phase: 'play' });
            const dealtToTwo = climb.redactEvents(result.events, 1)
                .filter(event => event.type === CoreEvent.CARD_MOVED);
            assert.lengthOf(dealtToTwo, 3);
            assert.isTrue(dealtToTwo.every(event => event.cardId === null));
        });

        it('offers play and endTurn to the player whose turn it is, and nothing to anyone else', () => {
            const runtime = startClimb();

            assert.deepEqual(runtime.legalActions(1), ['play', 'endTurn']);
            assert.deepEqual(runtime.legalActions(2), []);
        });
    });

    describe('winning', () => {
        it('whoever empties their stock pile wins, and the match is over', () => {
            const runtime = startClimb({ options: { stockSize: 1 } });
            const state = runtime.getStateForTests();
            const stockCard = moveCardForTests(runtime, 'WILD', 'deck', 'stock:1');
            state.zones.move(state.zones.cardsIn('stock:1')[0], 'deck', { emit() {} });

            expectOk(play(runtime, 1, stockCard));

            assert.deepEqual(runtime.outcome(), { winners: [1] });
            assert.equal(runtime.dispatch({ type: 'endTurn', playerId: 1 }).error.code, CoreErrors.GAME_OVER);
        });
    });

    describe('saving', () => {
        it('replays a save to the same match, from a number seed too', () => {
            const runtime = startClimb({ seed: 12345 });
            const firstPlayable = runtime.legalActions(1);
            assert.include(firstPlayable, 'endTurn');
            expectOk(runtime.dispatch({ type: 'endTurn', playerId: 1 }));
            expectOk(runtime.dispatch({ type: 'endTurn', playerId: 2 }));

            const saved = JSON.parse(JSON.stringify(runtime.save()));
            const loaded = GameRuntime.load(climb, saved);

            assert.deepEqual(loaded.save(), runtime.save());
            for (const playerId of [1, 2]) {
                assert.deepEqual(loaded.view(playerId), runtime.view(playerId));
            }
        });
    });
});
