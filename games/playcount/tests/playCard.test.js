import { assert } from 'chai';
import { CoreEvent } from '@play/core';
import { PlayCountErrors } from '../src/index.js';
import {
    NO_EVENTS,
    startPlayCount,
    moveCardForTests,
    emptyZoneForTests,
    buildPileForTests,
    setHandForTests,
    playCard,
    expectOk,
    expectRefused,
} from './helpers.js';

describe('PlayCount: playing onto build piles', () => {
    describe('what fits', () => {
        it('starts an empty build pile with a 1', () => {
            const runtime = startPlayCount();
            const [one] = setHandForTests(runtime, 1, ['NUMBER_1', 'NUMBER_5']);

            const result = expectOk(playCard(runtime, 1, one, 3));

            assert.deepInclude(result.events, { type: CoreEvent.CARD_MOVED, cardId: one, from: 'hand:1', to: 'build:3' });
            assert.deepInclude(runtime.view(2).buildPiles, { buildPile: 3, value: 1, needs: 2 });
        });

        it('refuses anything but a 1 or a wild on an empty build pile', () => {
            const runtime = startPlayCount();
            const [two] = setHandForTests(runtime, 1, ['NUMBER_2']);

            const result = expectRefused(playCard(runtime, 1, two, 1), PlayCountErrors.CARD_CANT_DO_THAT);

            assert.equal(result.error.message, 'Build pile 1 needs a 1');
        });

        it('needs exactly one more than the top of the build pile', () => {
            const runtime = startPlayCount();
            buildPileForTests(runtime, 2, 4);
            const [three, six, five] = setHandForTests(runtime, 1, ['NUMBER_3', 'NUMBER_6', 'NUMBER_5']);

            expectRefused(playCard(runtime, 1, three, 2), PlayCountErrors.CARD_CANT_DO_THAT);
            expectRefused(playCard(runtime, 1, six, 2), PlayCountErrors.CARD_CANT_DO_THAT);
            expectOk(playCard(runtime, 1, five, 2));
            expectOk(playCard(runtime, 1, six, 2));
            assert.equal(runtime.view(1).buildPiles[1].value, 6);
        });

        it('plays a wild as whatever number the build pile needs, and shows it', () => {
            const runtime = startPlayCount();
            buildPileForTests(runtime, 4, 6);
            const [firstWild, secondWild] = setHandForTests(runtime, 1, ['WILD', 'WILD', 'NUMBER_9']);

            expectOk(playCard(runtime, 1, firstWild, 1));
            expectOk(playCard(runtime, 1, secondWild, 4));

            const view = runtime.view(2);
            assert.deepEqual(view.zones['build:1'].cards, [{ id: firstWild, key: 'WILD', playedAs: 1 }]);
            assert.deepEqual(view.zones['build:4'].cards[6], { id: secondWild, key: 'WILD', playedAs: 7 });
            assert.deepEqual(view.buildPiles[3], { buildPile: 4, value: 7, needs: 8 });
        });

        it('plays any number of cards in one turn', () => {
            const runtime = startPlayCount();
            const hand = setHandForTests(runtime, 1, ['NUMBER_1', 'NUMBER_2', 'NUMBER_3', 'NUMBER_4', 'NUMBER_7']);

            for (const cardId of hand.slice(0, 4)) {
                expectOk(playCard(runtime, 1, cardId, 1));
            }

            assert.equal(runtime.view(1).buildPiles[0].value, 4);
            assert.deepEqual(runtime.view(1).turn, { playerId: 1, phase: 'play' });
        });
    });

    describe('where a card may come from', () => {
        it('plays the top of the stock pile, and only the top, and the next card then shows', () => {
            const runtime = startPlayCount();
            const buried = moveCardForTests(runtime, 'NUMBER_1', 'deck', 'stock:1');
            const top = moveCardForTests(runtime, 'NUMBER_1', 'deck', 'stock:1');

            expectRefused(playCard(runtime, 1, buried, 1), PlayCountErrors.CARD_NOT_THERE);
            expectOk(playCard(runtime, 1, top, 1));

            assert.equal(runtime.view(2).zones['stock:1'].top.id, buried);
        });

        it('plays the top of any of the player\'s own discard piles, and only the top', () => {
            const runtime = startPlayCount();
            const buried = moveCardForTests(runtime, 'NUMBER_1', 'deck', 'discard:1:3');
            const top = moveCardForTests(runtime, 'NUMBER_1', 'deck', 'discard:1:3');

            expectRefused(playCard(runtime, 1, buried, 1), PlayCountErrors.CARD_NOT_THERE);
            expectOk(playCard(runtime, 1, top, 1));
            expectOk(playCard(runtime, 1, buried, 2));
        });

        it('refuses another player\'s cards, the deck, and cards already on a build pile', () => {
            const runtime = startPlayCount();
            const theirHand = moveCardForTests(runtime, 'NUMBER_1', 'deck', 'hand:2');
            const theirStock = moveCardForTests(runtime, 'NUMBER_1', 'deck', 'stock:2');
            const theirDiscard = moveCardForTests(runtime, 'NUMBER_1', 'deck', 'discard:2:1');
            const inDeck = moveCardForTests(runtime, 'NUMBER_1', 'deck', 'deck');
            const onBuild = moveCardForTests(runtime, 'NUMBER_1', 'deck', 'build:1');

            for (const cardId of [theirHand, theirStock, theirDiscard, inDeck]) {
                expectRefused(playCard(runtime, 1, cardId, 2), PlayCountErrors.CARD_NOT_THERE);
            }
            expectRefused(playCard(runtime, 1, onBuild, 2), PlayCountErrors.CARD_NOT_THERE);
        });

        it('refuses a card id that doesn\'t exist', () => {
            const runtime = startPlayCount();

            for (const cardId of [0, 999, '1', null, undefined, { id: 1 }]) {
                expectRefused(playCard(runtime, 1, cardId, 1), PlayCountErrors.CARD_NOT_THERE);
            }
        });
    });

    describe('refusals', () => {
        it('refuses a build pile that isn\'t 1 to 4', () => {
            const runtime = startPlayCount();
            const [one] = setHandForTests(runtime, 1, ['NUMBER_1']);

            for (const buildPile of [0, 5, 1.5, '1', null, undefined]) {
                expectRefused(playCard(runtime, 1, one, buildPile), PlayCountErrors.BAD_TARGET);
            }
        });

        it('refuses a player whose turn it isn\'t, before anything else', () => {
            const runtime = startPlayCount();
            const theirs = moveCardForTests(runtime, 'NUMBER_1', 'deck', 'hand:2');

            expectRefused(playCard(runtime, 2, theirs, 1), PlayCountErrors.NOT_YOUR_TURN);
            expectRefused(playCard(runtime, 2, theirs, 9), PlayCountErrors.NOT_YOUR_TURN);
        });

        it('changes nothing when refused', () => {
            const runtime = startPlayCount();
            const [two] = setHandForTests(runtime, 1, ['NUMBER_2']);
            const before = runtime.view(1);

            expectRefused(playCard(runtime, 1, two, 1), PlayCountErrors.CARD_CANT_DO_THAT);

            assert.deepEqual(runtime.view(1), before);
            assert.lengthOf(runtime.save().commands, 0);
        });
    });

    describe('completing a build pile', () => {
        it('shuffles a build pile that reaches 12 back into the deck', () => {
            const runtime = startPlayCount();
            buildPileForTests(runtime, 2, 11);
            const [twelve] = setHandForTests(runtime, 1, ['NUMBER_12', 'NUMBER_8']);
            const deckBefore = runtime.view(1).zones.deck.count;

            const result = expectOk(playCard(runtime, 1, twelve, 2));

            const view = runtime.view(1);
            assert.deepEqual(view.zones['build:2'], { count: 0, cards: [] });
            assert.deepEqual(view.buildPiles[1], { buildPile: 2, value: 0, needs: 1 });
            assert.equal(view.zones.deck.count, deckBefore + 12);
            assert.deepInclude(result.events, { type: 'buildPileCleared', pileNumber: 2 });
            assert.equal(runtime.getStateForTests().zones.whereIs(twelve), 'deck');
        });

        it('finishes a build pile with a wild as 12, and the wilds in it forget their number', () => {
            const runtime = startPlayCount();
            buildPileForTests(runtime, 1, 5);
            const middleWild = moveCardForTests(runtime, 'WILD', 'deck', 'build:1');
            for (let number = 7; number <= 11; number += 1) {
                moveCardForTests(runtime, `NUMBER_${number}`, 'deck', 'build:1');
            }
            const state = runtime.getStateForTests();
            state.cards.get(middleWild).state.playedAs = 6;
            const [lastWild] = setHandForTests(runtime, 1, ['WILD', 'NUMBER_3']);

            expectOk(playCard(runtime, 1, lastWild, 1));

            assert.equal(runtime.view(1).buildPiles[0].value, 0);
            assert.isNull(state.cards.get(middleWild).state.playedAs);
            assert.isNull(state.cards.get(lastWild).state.playedAs);
        });

        it('starts the cleared pile again from 1', () => {
            const runtime = startPlayCount();
            buildPileForTests(runtime, 3, 11);
            const [twelve, one] = setHandForTests(runtime, 1, ['NUMBER_12', 'NUMBER_1', 'NUMBER_4']);

            expectOk(playCard(runtime, 1, twelve, 3));
            expectOk(playCard(runtime, 1, one, 3));

            assert.equal(runtime.view(1).buildPiles[2].value, 1);
        });
    });

    describe('running out of hand cards', () => {
        it('draws five more cards at once when the hand empties mid-turn', () => {
            const runtime = startPlayCount();
            const [one, two] = setHandForTests(runtime, 1, ['NUMBER_1', 'NUMBER_2']);
            const deckBefore = runtime.view(1).zones.deck.count;

            expectOk(playCard(runtime, 1, one, 1));
            assert.lengthOf(runtime.view(1).zones['hand:1'].cards, 1);
            const result = expectOk(playCard(runtime, 1, two, 1));

            assert.lengthOf(runtime.view(1).zones['hand:1'].cards, 5);
            assert.equal(runtime.view(1).zones.deck.count, deckBefore - 5);
            const drawn = result.events.filter(event => event.type === CoreEvent.CARD_MOVED && event.to === 'hand:1');
            assert.lengthOf(drawn, 5);
        });

        it('draws what is left when the deck has fewer than five, and the turn goes on', () => {
            const runtime = startPlayCount();
            const [one] = setHandForTests(runtime, 1, ['NUMBER_1']);
            const zones = runtime.getStateForTests().zones;
            for (const cardId of zones.cardsIn('deck').slice(2)) {
                zones.move(cardId, 'discard:2:1', NO_EVENTS);
            }

            expectOk(playCard(runtime, 1, one, 1));

            assert.lengthOf(runtime.view(1).zones['hand:1'].cards, 2);
            assert.equal(runtime.view(1).zones.deck.count, 0);
            assert.deepEqual(runtime.view(1).turn, { playerId: 1, phase: 'play' });
        });

        it('leaves the hand empty when there is nothing left to draw', () => {
            const runtime = startPlayCount();
            const [one] = setHandForTests(runtime, 1, ['NUMBER_1']);
            moveCardForTests(runtime, 'NUMBER_9', 'deck', 'stock:1');
            emptyZoneForTests(runtime, 'deck', 'discard:2:1');

            expectOk(playCard(runtime, 1, one, 1));

            assert.deepEqual(runtime.view(1).zones['hand:1'], { count: 0, cards: [] });
            assert.deepEqual(runtime.legalActions(1), ['endTurn']);
        });
    });
});
