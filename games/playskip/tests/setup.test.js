import { assert } from 'chai';
import { playSkip, DECK_SIZE } from '../src/index.js';
import { startPlaySkip, seatPlayers } from './helpers.js';

describe('PlaySkip setup', () => {
    describe('the deck', () => {
        it('has 162 cards: twelve of each number 1 to 12, and 18 +1s', () => {
            const cards = startPlaySkip().getStateForTests().cards.all();

            const copiesByKey = {};
            for (const card of cards) {
                copiesByKey[card.key] = (copiesByKey[card.key] || 0) + 1;
            }

            assert.lengthOf(cards, 162);
            assert.equal(DECK_SIZE, 162);
            for (let number = 1; number <= 12; number += 1) {
                assert.equal(copiesByKey[`NUMBER_${number}`], 12, `copies of ${number}`);
            }
            assert.equal(copiesByKey.PLUS_1, 18);
        });

        it('shuffles with the seed: the same seed deals the same table, another seed another', () => {
            const first = startPlaySkip({ seed: 'same' });
            const again = startPlaySkip({ seed: 'same' });
            const other = startPlaySkip({ seed: 'other' });

            assert.deepEqual(again.view(1), first.view(1));
            assert.notDeepEqual(other.view(1).zones['hand:1'], first.view(1).zones['hand:1']);
        });
    });

    describe('dealing', () => {
        for (const [playerCount, stockSize] of [[2, 30], [3, 30], [4, 30], [5, 20], [6, 20]]) {
            it(`deals ${stockSize}-card stock piles to ${playerCount} players by default`, () => {
                const players = seatPlayers(playerCount);
                const view = startPlaySkip({ players }).view(1);

                for (const playerId of players) {
                    assert.equal(view.zones[`stock:${playerId}`].count, stockSize);
                }
                assert.equal(view.zones.deck.count, DECK_SIZE - playerCount * stockSize - 5);
            });
        }

        it('deals the stock size the stockSize option asks for', () => {
            const view = startPlaySkip({ players: [1, 2, 3, 4, 5], options: { stockSize: 7 } }).view(1);

            assert.equal(view.zones['stock:1'].count, 7);
            assert.equal(view.zones['stock:5'].count, 7);
        });

        it('deals more than the usual 30, up to 100, when the deck has the cards', () => {
            const bigDeck = {};
            for (const [key, count] of Object.entries(playSkip.defaultOptions.deck)) {
                bigDeck[key] = count * 4;
            }

            const twoPlayers = startPlaySkip({ options: { stockSize: 50 } }).view(1);
            const sixPlayers = startPlaySkip({ players: seatPlayers(6), options: { stockSize: 100, deck: bigDeck } }).view(1);

            assert.equal(twoPlayers.zones['stock:2'].count, 50);
            assert.equal(sixPlayers.zones['stock:6'].count, 100);
        });

        it('fills only the first player\'s hand, to five, and starts their play phase', () => {
            const view = startPlaySkip({ players: [1, 2, 3] }).view(1);

            assert.lengthOf(view.zones['hand:1'].cards, 5);
            assert.deepEqual(view.zones['hand:2'], { count: 0 });
            assert.deepEqual(view.turn, { playerId: 1, phase: 'play' });
        });

        it('starts with empty build and discard piles', () => {
            const view = startPlaySkip().view(1);

            for (let pile = 1; pile <= 4; pile += 1) {
                assert.deepEqual(view.zones[`build:${pile}`], { count: 0, cards: [] });
                assert.deepEqual(view.zones[`discard:1:${pile}`], { count: 0, cards: [] });
                assert.deepEqual(view.zones[`discard:2:${pile}`], { count: 0, cards: [] });
            }
            assert.isNull(view.outcome);
        });
    });

    describe('options and players', () => {
        it('declares its options, with 5 cards in hand, 4 discard piles and step cards off by default', () => {
            const { deck, ...others } = playSkip.defaultOptions;

            assert.deepEqual(others, { stockSize: null, handSize: 5, discardPiles: 4, stepCards: false });
            assert.isObject(deck);
        });

        it('refuses a stock size that isn\'t a whole number from 1 to 100', () => {
            for (const stockSize of [0, 101, 2.5, '10', -1, 1e300]) {
                assert.throws(() => startPlaySkip({ options: { stockSize } }), /stockSize/, String(stockSize));
            }
        });

        it('refuses a stock size the deck can\'t deal to every player', () => {
            const sixPlayers = seatPlayers(6);

            assert.throws(() => startPlaySkip({ players: sixPlayers, options: { stockSize: 27 } }), /stockSize 27/);
            assert.doesNotThrow(() => startPlaySkip({ players: sixPlayers, options: { stockSize: 26 } }));
        });

        it('checks the deck size in validateOptions once it knows the player count', () => {
            const options = { ...playSkip.defaultOptions, stockSize: 27 };

            assert.match(playSkip.validateOptions(options, { playerCount: 6 }), /needs 167 cards/);
            assert.isNull(playSkip.validateOptions(options, { playerCount: 5 }));
            assert.isNull(playSkip.validateOptions(options), 'no player count yet, as in a lobby');
        });

        it('refuses options it doesn\'t know, and teams', () => {
            assert.throws(() => startPlaySkip({ options: { teams: true } }));
        });

        it('seats two to six players', () => {
            assert.equal(playSkip.minPlayers, 2);
            assert.equal(playSkip.maxPlayers, 6);
            assert.throws(() => startPlaySkip({ players: [1] }));
            assert.throws(() => startPlaySkip({ players: seatPlayers(7) }));
        });
    });
});
