import { assert } from 'chai';
import { CoreEvent } from '@play/core';
import { playSkip } from '../src/index.js';
import {
    startPlaySkip,
    moveCardForTests,
    buildPileForTests,
    setHandForTests,
    playCard,
    discard,
    expectOk,
    shownCardIds,
} from './helpers.js';

// The cardMoved events into the hand, as the viewer receives them.
const dealtIntoHand = (events, viewerId, handZoneId) => {
    return playSkip.redactEvents(events, viewerId)
        .filter(event => event.type === CoreEvent.CARD_MOVED && event.to === handZoneId);
};

describe('PlaySkip: what each player sees', () => {
    describe('views', () => {
        it('shows your own hand, and only the count of anyone else\'s', () => {
            const runtime = startPlaySkip();
            const hand = setHandForTests(runtime, 1, ['NUMBER_3', 'PLUS_1']);

            assert.deepEqual(runtime.view(1).zones['hand:1'], {
                count: 2,
                cards: [{ id: hand[0], key: 'NUMBER_3' }, { id: hand[1], key: 'PLUS_1', playedAs: null }],
            });
            assert.deepEqual(runtime.view(2).zones['hand:1'], { count: 2 });
        });

        it('shows every stock pile\'s top card and count to everyone', () => {
            const runtime = startPlaySkip();
            const top = moveCardForTests(runtime, 'NUMBER_6', 'deck', 'stock:2');

            for (const viewerId of [1, 2]) {
                assert.deepEqual(runtime.view(viewerId).zones['stock:2'], { count: 31, top: { id: top, key: 'NUMBER_6' } });
            }
        });

        it('shows every discard pile, whole, to everyone', () => {
            const runtime = startPlaySkip();
            const bottom = moveCardForTests(runtime, 'NUMBER_6', 'deck', 'discard:1:2');
            const top = moveCardForTests(runtime, 'NUMBER_2', 'deck', 'discard:1:2');

            assert.deepEqual(runtime.view(2).zones['discard:1:2'], {
                count: 2,
                cards: [{ id: bottom, key: 'NUMBER_6' }, { id: top, key: 'NUMBER_2' }],
            });
        });

        it('shows the build piles and the number each has reached', () => {
            const runtime = startPlaySkip();
            buildPileForTests(runtime, 3, 5);

            const view = runtime.view(2);
            assert.equal(view.zones['build:3'].count, 5);
            assert.deepEqual(view.buildPiles, [
                { buildPile: 1, value: 0, needs: 1 },
                { buildPile: 2, value: 0, needs: 1 },
                { buildPile: 3, value: 5, needs: 6 },
                { buildPile: 4, value: 0, needs: 1 },
            ]);
        });

        it('shows only the count of the deck, and no card id the viewer may not see', () => {
            const runtime = startPlaySkip({ players: [1, 2, 3] });
            const state = runtime.getStateForTests();
            const view = runtime.view(2);

            const visibleIds = [
                ...state.zones.cardsIn('hand:2'),
                state.zones.topCard('stock:1'),
                state.zones.topCard('stock:2'),
                state.zones.topCard('stock:3'),
            ];
            assert.sameMembers(shownCardIds(view), visibleIds);
            assert.deepEqual(view.zones.deck, { count: state.zones.count('deck') });
        });

        it('says whose turn it is, the players in turn order, and the card definitions', () => {
            const view = startPlaySkip({ players: [4, 2, 7] }).view(7);

            assert.equal(view.viewerId, 7);
            assert.deepEqual(view.players, [4, 2, 7]);
            assert.deepEqual(view.turn, { playerId: 4, phase: 'play' });
            assert.deepEqual(view.definitions.NUMBER_12, { number: 12 });
            assert.deepEqual(view.definitions.PLUS_1, { tags: ['special'], operation: 'PLUS', amount: 1 });
        });

        it('shares nothing with the state', () => {
            const runtime = startPlaySkip();
            const view = runtime.view(1);

            view.zones['hand:1'].cards.pop();
            view.players.push(9);
            view.definitions.PLUS_1.tags.push('changed');

            assert.lengthOf(runtime.view(1).zones['hand:1'].cards, 5);
            assert.deepEqual(runtime.view(1).players, [1, 2]);
            assert.deepEqual(runtime.view(1).definitions.PLUS_1.tags, ['special']);
        });
    });

    describe('events', () => {
        it('hides the cards dealt into someone else\'s hand, and shows them to the owner', () => {
            const runtime = startPlaySkip();
            const [card] = setHandForTests(runtime, 1, ['NUMBER_9']);

            const result = expectOk(discard(runtime, 1, card, 1));

            const seenByOthers = dealtIntoHand(result.events, 1, 'hand:2');
            const seenByOwner = dealtIntoHand(result.events, 2, 'hand:2');
            assert.lengthOf(seenByOthers, 5);
            assert.isTrue(seenByOthers.every(event => event.cardId === null));
            assert.isTrue(seenByOwner.every(event => event.cardId !== null));
        });

        it('shows everyone a card played from a stock pile', () => {
            const runtime = startPlaySkip();
            const one = moveCardForTests(runtime, 'NUMBER_1', 'deck', 'stock:1');

            const result = expectOk(playCard(runtime, 1, one, 1));

            assert.deepEqual(playSkip.redactEvents(result.events, 2), [
                { type: CoreEvent.CARD_MOVED, cardId: one, from: 'stock:1', to: 'build:1' },
            ]);
        });

        it('shows the cards of a cleared build pile going into the deck, as they were face up', () => {
            const runtime = startPlaySkip();
            buildPileForTests(runtime, 1, 11);
            const [twelve] = setHandForTests(runtime, 1, ['NUMBER_12', 'NUMBER_5']);

            const result = expectOk(playCard(runtime, 1, twelve, 1));

            const intoDeck = playSkip.redactEvents(result.events, 2)
                .filter(event => event.type === CoreEvent.CARD_MOVED && event.to === 'deck');
            assert.lengthOf(intoDeck, 12);
            assert.isTrue(intoDeck.every(event => event.cardId !== null));
        });
    });
});
