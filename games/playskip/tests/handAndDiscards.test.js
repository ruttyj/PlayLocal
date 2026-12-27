import { assert } from 'chai';
import { GameRuntime } from '@play/core';
import { playRandomMoves } from '@play/core/testing';
import { playSkip, PlaySkipErrors } from '../src/index.js';
import {
    startPlaySkip,
    moveCardForTests,
    setHandForTests,
    playCard,
    discard,
    expectOk,
    expectRefused,
} from './helpers.js';
import { playBotTurn } from './bot.js';

// The host's handSize and discardPiles options.

const discardZoneIds = (view, playerId) => {
    return Object.keys(view.zones).filter(zoneId => zoneId.startsWith(`discard:${playerId}`));
};

const discardFirstCard = (runtime, playerId) => {
    const [card] = runtime.view(playerId).zones[`hand:${playerId}`].cards;
    expectOk(discard(runtime, playerId, card.id, 1));
};

describe('PlaySkip: hand size and discard piles', () => {
    describe('the hand size', () => {
        for (const handSize of [1, 3, 10]) {
            it(`fills a hand to ${handSize} at the start of every turn`, () => {
                const runtime = startPlaySkip({ options: { handSize } });
                assert.equal(runtime.view(1).zones['hand:1'].count, handSize);

                discardFirstCard(runtime, 1);
                assert.equal(runtime.view(1).zones['hand:1'].count, handSize - 1);
                assert.equal(runtime.view(1).zones['hand:2'].count, handSize);

                discardFirstCard(runtime, 2);
                assert.equal(runtime.view(1).zones['hand:1'].count, handSize);
            });

            it(`fills a hand to ${handSize} again when it empties mid-turn`, () => {
                const runtime = startPlaySkip({ options: { handSize } });
                const [one] = setHandForTests(runtime, 1, ['NUMBER_1']);

                expectOk(playCard(runtime, 1, one, 1));

                assert.equal(runtime.view(1).zones['hand:1'].count, handSize);
                assert.deepEqual(runtime.view(1).turn, { playerId: 1, phase: 'play' });
            });
        }
    });

    describe('the discard piles', () => {
        it('gives every player as many as the host chose, face up and numbered from 1', () => {
            const onePile = startPlaySkip({ players: [1, 2, 3], options: { discardPiles: 1 } }).view(1);
            const sixPiles = startPlaySkip({ players: [1, 2, 3], options: { discardPiles: 6 } }).view(1);

            for (const playerId of [1, 2, 3]) {
                assert.deepEqual(discardZoneIds(onePile, playerId), [`discard:${playerId}:1`]);
                assert.lengthOf(discardZoneIds(sixPiles, playerId), 6);
                assert.deepEqual(sixPiles.zones[`discard:${playerId}:6`], { count: 0, cards: [] });
            }
        });

        for (const discardPiles of [1, 6]) {
            it(`takes a discard onto pile ${discardPiles} of ${discardPiles}, and refuses one onto pile ${discardPiles + 1}`, () => {
                const runtime = startPlaySkip({ options: { discardPiles } });
                const [seven] = setHandForTests(runtime, 1, ['NUMBER_7', 'NUMBER_3']);

                const refused = expectRefused(discard(runtime, 1, seven, discardPiles + 1), PlaySkipErrors.BAD_TARGET);
                assert.equal(refused.error.message, `Choose a discard pile from 1 to ${discardPiles}`);

                expectOk(discard(runtime, 1, seven, discardPiles));
                assert.deepEqual(runtime.view(2).zones[`discard:1:${discardPiles}`].cards, [{ id: seven, key: 'NUMBER_7' }]);
            });
        }

        it('offers every one of them for a hand card', () => {
            const runtime = startPlaySkip({ options: { discardPiles: 6 } });
            setHandForTests(runtime, 1, ['NUMBER_7']);

            const discards = runtime.legalMoves(1).filter(move => move.command.type === 'discard');

            assert.lengthOf(discards, 6);
            assert.deepEqual(discards.map(move => move.targets[0].zoneId), discardZoneIds(runtime.view(1), 1));
        });

        it('plays the top card of every one of them', () => {
            const runtime = startPlaySkip({ options: { discardPiles: 6 } });
            const topCardIds = [];
            for (let pile = 1; pile <= 6; pile += 1) {
                moveCardForTests(runtime, 'NUMBER_9', 'deck', `discard:1:${pile}`);
                topCardIds.push(moveCardForTests(runtime, `NUMBER_${pile}`, 'deck', `discard:1:${pile}`));
            }

            for (const cardId of topCardIds) {
                expectOk(playCard(runtime, 1, cardId, 1));
            }

            assert.equal(runtime.view(1).buildPiles[0].value, 6);
        });
    });

    describe('the options', () => {
        it('refuses anything but a whole number from 1 to 10 cards and 1 to 6 piles', () => {
            for (const handSize of [0, 11, -1, 2.5, '5', null, 1e300]) {
                assert.throws(() => startPlaySkip({ options: { handSize } }), /handSize must be/, String(handSize));
            }
            for (const discardPiles of [0, 7, -1, 2.5, '4', null, 1e300]) {
                assert.throws(() => startPlaySkip({ options: { discardPiles } }), /discardPiles must be/, String(discardPiles));
            }
        });

        it('checks that the deck fills a hand of the chosen size after the stock piles', () => {
            // Six stock piles of 26 leave 6 of the 162 cards.
            const options = { ...playSkip.defaultOptions, stockSize: 26 };

            assert.isNull(playSkip.validateOptions({ ...options, handSize: 6 }, { playerCount: 6 }));
            assert.match(
                playSkip.validateOptions({ ...options, handSize: 7 }, { playerCount: 6 }),
                /with handSize 7 needs 163 cards for 6 players, but the deck has 162/,
            );
        });

        it('tells every player both, so their table can make room', () => {
            const runtime = startPlaySkip({ options: { handSize: 7, discardPiles: 3 } });

            assert.deepEqual(runtime.view(2).settings, { handSize: 7, discardPiles: 3 });
        });

        it('plays a match saved before they existed with 5 cards and 4 piles', () => {
            const runtime = startPlaySkip();
            for (let turn = 0; turn < 6; turn += 1) {
                playBotTurn(runtime, turn);
            }
            const save = runtime.save();
            const { handSize, discardPiles, ...oldOptions } = save.options;
            assert.deepEqual([handSize, discardPiles], [5, 4]);

            const loaded = GameRuntime.load(playSkip, { ...save, options: oldOptions });

            assert.deepEqual(loaded.view(1), runtime.view(1));
            assert.deepEqual(loaded.legalMoves(1), runtime.legalMoves(1));
        });
    });

    describe('whole matches', () => {
        for (const [handSize, discardPiles] of [[1, 1], [10, 6]]) {
            it(`plays to an end with ${handSize} in hand and ${discardPiles} to discard on, every offered move dispatching`, () => {
                const match = { players: [1, 2, 3], seed: 'sizes', options: { stockSize: 5, handSize, discardPiles } };

                const { isOver } = playRandomMoves(playSkip, match, { maxCommands: 3000, replayEvery: 100 });

                assert.isTrue(isOver);
            });
        }
    });
});
