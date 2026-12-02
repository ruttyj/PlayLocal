import { assert } from 'chai';
import { playCount, DECK_SIZE } from '../src/index.js';
import { startPlayCount, seatPlayers } from './helpers.js';

describe('PlayCount setup', () => {
    describe('the deck', () => {
        it('has 162 cards: twelve of each number 1 to 12, and 18 wilds', () => {
            const cards = startPlayCount().getStateForTests().cards.all();

            const copiesByKey = {};
            for (const card of cards) {
                copiesByKey[card.key] = (copiesByKey[card.key] || 0) + 1;
            }

            assert.lengthOf(cards, 162);
            assert.equal(DECK_SIZE, 162);
            for (let number = 1; number <= 12; number += 1) {
                assert.equal(copiesByKey[`NUMBER_${number}`], 12, `copies of ${number}`);
            }
            assert.equal(copiesByKey.WILD, 18);
        });

        it('shuffles with the seed: the same seed deals the same table, another seed another', () => {
            const first = startPlayCount({ seed: 'same' });
            const again = startPlayCount({ seed: 'same' });
            const other = startPlayCount({ seed: 'other' });

            assert.deepEqual(again.view(1), first.view(1));
            assert.notDeepEqual(other.view(1).zones['hand:1'], first.view(1).zones['hand:1']);
        });
    });

    describe('dealing', () => {
        for (const [playerCount, stockSize] of [[2, 30], [3, 30], [4, 30], [5, 20], [6, 20]]) {
            it(`deals ${stockSize}-card stock piles to ${playerCount} players by default`, () => {
                const players = seatPlayers(playerCount);
                const view = startPlayCount({ players }).view(1);

                for (const playerId of players) {
                    assert.equal(view.zones[`stock:${playerId}`].count, stockSize);
                }
                assert.equal(view.zones.deck.count, DECK_SIZE - playerCount * stockSize - 5);
            });
        }

        it('deals the stock size the stockSize option asks for', () => {
            const view = startPlayCount({ players: [1, 2, 3, 4, 5], options: { stockSize: 7 } }).view(1);

            assert.equal(view.zones['stock:1'].count, 7);
            assert.equal(view.zones['stock:5'].count, 7);
        });

        it('fills only the first player\'s hand, to five, and starts their play phase', () => {
            const view = startPlayCount({ players: [1, 2, 3] }).view(1);

            assert.lengthOf(view.zones['hand:1'].cards, 5);
            assert.deepEqual(view.zones['hand:2'], { count: 0 });
            assert.deepEqual(view.turn, { playerId: 1, phase: 'play' });
        });

        it('starts with empty build and discard piles', () => {
            const view = startPlayCount().view(1);

            for (let pile = 1; pile <= 4; pile += 1) {
                assert.deepEqual(view.zones[`build:${pile}`], { count: 0, cards: [] });
                assert.deepEqual(view.zones[`discard:1:${pile}`], { count: 0, cards: [] });
                assert.deepEqual(view.zones[`discard:2:${pile}`], { count: 0, cards: [] });
            }
            assert.isNull(view.outcome);
        });
    });

    describe('options and players', () => {
        it('declares stockSize, null by default', () => {
            assert.deepEqual(playCount.defaultOptions, { stockSize: null });
        });

        it('refuses a stock size that isn\'t a whole number from 1 to 30', () => {
            for (const stockSize of [0, 31, 2.5, '10', -1, 1e300]) {
                assert.throws(() => startPlayCount({ options: { stockSize } }), /stockSize/, String(stockSize));
            }
        });

        it('refuses a stock size the deck can\'t deal to every player', () => {
            const sixPlayers = seatPlayers(6);

            assert.throws(() => startPlayCount({ players: sixPlayers, options: { stockSize: 27 } }), /stockSize 27/);
            assert.doesNotThrow(() => startPlayCount({ players: sixPlayers, options: { stockSize: 26 } }));
        });

        it('checks the deck size in validateOptions once it knows the player count', () => {
            assert.match(playCount.validateOptions({ stockSize: 27 }, { playerCount: 6 }), /needs 167 cards/);
            assert.isNull(playCount.validateOptions({ stockSize: 27 }, { playerCount: 5 }));
            assert.isNull(playCount.validateOptions({ stockSize: 27 }), 'no player count yet, as in a lobby');
        });

        it('refuses options it doesn\'t know, and teams', () => {
            assert.throws(() => startPlayCount({ options: { teams: true } }));
        });

        it('seats two to six players', () => {
            assert.equal(playCount.minPlayers, 2);
            assert.equal(playCount.maxPlayers, 6);
            assert.throws(() => startPlayCount({ players: [1] }));
            assert.throws(() => startPlayCount({ players: seatPlayers(7) }));
        });
    });
});
