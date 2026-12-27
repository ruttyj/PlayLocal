import { assert } from 'chai';
import { GameRuntime } from '@play/core';
import { playSkip, PlaySkipErrors } from '../src/index.js';
import { playResult } from '../src/specialCards.js';
import {
    startPlaySkip,
    seatPlayers,
    moveCardForTests,
    buildPileForTests,
    setHandForTests,
    playCard,
    expectOk,
    expectRefused,
} from './helpers.js';
import { playBotGame } from './bot.js';

const { deck: DEFAULT_DECK } = playSkip.defaultOptions;

const startWithStepCards = (options = {}) => {
    return startPlaySkip({ options: { stepCards: true, ...options } });
};

// Every card on the table, however it is spread over the zones.
const countCards = (runtime) => {
    const { zones } = runtime.getStateForTests();
    let count = 0;
    for (const zoneId of zones.zoneIds()) {
        count += zones.count(zoneId);
    }
    return count;
};

// Plays one step card from player 1's hand onto build pile 1 after building it up to `from`.
const playStepFrom = (from, key) => {
    const runtime = startWithStepCards();
    buildPileForTests(runtime, 1, from);
    const [stepCard] = setHandForTests(runtime, 1, [key, 'NUMBER_7']);
    const cardsBefore = countCards(runtime);

    const result = expectOk(playCard(runtime, 1, stepCard, 1));

    assert.equal(countCards(runtime), cardsBefore, 'no card is lost');
    return { runtime, result, stepCard, view: runtime.view(1) };
};

const wasCleared = (result) => {
    return result.events.some(event => event.type === 'buildPileCleared');
};

describe('PlaySkip: step cards', () => {
    describe('the wrap rule', () => {
        it('moves round modulo 12 from every value, where 12 stands for a complete pile', () => {
            for (let value = 0; value < 12; value += 1) {
                const cards = [
                    [-1, { operation: 'MINUS', amount: 1 }],
                    [1, { number: value + 1 }],
                    [2, { operation: 'PLUS', amount: 2 }],
                ];
                for (const [step, definition] of cards) {
                    const { value: after } = playResult(value, definition);
                    assert.equal(after % 12, (value + step + 12) % 12, `${value} moved by ${step}`);
                    assert.isTrue(after >= 0 && after <= 12, `${value} moved by ${step} is ${after}`);
                }
            }
        });

        const cases = [
            [0, 'MINUS_1', 11],
            [11, 'PLUS_2', 1],
            [0, 'PLUS_2', 2],
            [10, 'PLUS_2', 0],
            [9, 'PLUS_2', 11],
            [1, 'MINUS_1', 0],
            [11, 'MINUS_1', 10],
        ];
        for (const [from, key, to] of cases) {
            it(`${key} on ${from} makes ${to}`, () => {
                const { view } = playStepFrom(from, key);
                assert.deepEqual(view.buildPiles[0], { buildPile: 1, value: to, needs: to + 1 });
            });
        }
    });

    describe('the cards on the pile', () => {
        it('shows what a step card was played as, and the pile goes on from there', () => {
            const { runtime, stepCard, view } = playStepFrom(0, 'MINUS_1');
            assert.deepEqual(view.zones['build:1'].cards, [{ id: stepCard, key: 'MINUS_1', playedAs: 11 }]);

            const [one, twelve] = setHandForTests(runtime, 1, ['NUMBER_1', 'NUMBER_12', 'NUMBER_7']);
            expectRefused(playCard(runtime, 1, one, 1), PlaySkipErrors.CARD_CANT_DO_THAT);
            assert.isTrue(wasCleared(expectOk(playCard(runtime, 1, twelve, 1))));
            assert.equal(runtime.view(1).buildPiles[0].value, 0);
        });

        it('a +2 past 12 completes the pile and stays behind as the next pile\'s 1', () => {
            const { runtime, result, stepCard, view } = playStepFrom(11, 'PLUS_2');

            assert.isTrue(wasCleared(result));
            assert.deepEqual(view.zones['build:1'].cards, [{ id: stepCard, key: 'PLUS_2', playedAs: 1 }]);
            const [two] = setHandForTests(runtime, 1, ['NUMBER_2', 'NUMBER_7']);
            expectOk(playCard(runtime, 1, two, 1));
            assert.equal(runtime.view(1).buildPiles[0].value, 2);
        });

        it('a +2 landing on 12 clears the whole pile, and forgets what it was played as', () => {
            const { runtime, result, stepCard, view } = playStepFrom(10, 'PLUS_2');

            assert.isTrue(wasCleared(result));
            assert.equal(view.zones['build:1'].count, 0);
            assert.isNull(runtime.getStateForTests().cards.get(stepCard).state.playedAs);
        });

        it('a -1 on a 1 empties the pile into the deck without completing it', () => {
            const { runtime, result, stepCard, view } = playStepFrom(1, 'MINUS_1');

            assert.isFalse(wasCleared(result));
            assert.equal(view.zones['build:1'].count, 0);
            assert.equal(runtime.getStateForTests().zones.whereIs(stepCard), 'deck');
        });

        it('a +1 after a step card counts on from its value', () => {
            const { runtime } = playStepFrom(4, 'PLUS_2');
            const [plusOne] = setHandForTests(runtime, 1, ['PLUS_1', 'NUMBER_7']);

            expectOk(playCard(runtime, 1, plusOne, 1));

            assert.equal(runtime.view(1).zones['build:1'].cards.at(-1).playedAs, 7);
        });
    });

    it('fits every build pile, and wins as the last stock card', () => {
        const runtime = startWithStepCards({ stockSize: 1 });
        const state = runtime.getStateForTests();
        state.zones.move(state.zones.topCard('stock:1'), 'deck', { emit() {} });
        const lastCard = moveCardForTests(runtime, 'PLUS_2', 'deck', 'stock:1');
        buildPileForTests(runtime, 2, 11);

        const piles = runtime.legalMoves(1)
            .filter(move => move.command.type === 'playCard' && move.command.cardId === lastCard)
            .map(move => move.command.buildPile);
        assert.deepEqual(piles, [1, 2, 3, 4]);

        expectOk(playCard(runtime, 1, lastCard, 2));
        assert.deepEqual(runtime.outcome().winners, [1]);
        assert.equal(runtime.view(1).buildPiles[1].value, 1);
    });

    for (const playerCount of [2, 4, 6]) {
        it(`bots play ${playerCount}-player matches to the end, and they replay the same`, () => {
            const runtime = startPlaySkip({ players: seatPlayers(playerCount), options: { stepCards: true } });

            playBotGame(runtime);

            assert.equal(countCards(runtime), 180);
            const loaded = GameRuntime.load(playSkip, JSON.parse(JSON.stringify(runtime.save())));
            assert.deepEqual(loaded.view(1), runtime.view(1));
        });
    }
});

describe('PlaySkip: the host\'s deck', () => {
    const problemWith = (options, context) => {
        return playSkip.validateOptions({ ...playSkip.defaultOptions, ...options }, context);
    };

    const copiesOf = (runtime, key) => {
        return runtime.getStateForTests().cards.all().filter(card => card.key === key).length;
    };

    it('leaves the step cards out until they are turned on, and has 18 +1s either way', () => {
        const without = startPlaySkip();
        assert.equal(countCards(without), 162);
        assert.equal(copiesOf(without, 'PLUS_1'), 18);
        assert.equal(copiesOf(without, 'PLUS_2'), 0);

        const withThem = startWithStepCards();
        assert.equal(countCards(withThem), 180);
        assert.equal(copiesOf(withThem, 'PLUS_1'), 18);
        assert.equal(copiesOf(withThem, 'PLUS_2'), 12);
        assert.equal(copiesOf(withThem, 'MINUS_1'), 6);
    });

    it('starts with step cards that keep the average move at exactly 1', () => {
        const { PLUS_2: plusTwos, MINUS_1: minusOnes, ...others } = DEFAULT_DECK;
        const ordinary = Object.values(others).reduce((total, count) => total + count, 0);

        const totalMove = ordinary + 2 * plusTwos - minusOnes;
        assert.equal(totalMove, ordinary + plusTwos + minusOnes);
    });

    it('builds the deck from the host\'s counts, none of a card included', () => {
        const runtime = startPlaySkip({ options: { deck: { ...DEFAULT_DECK, NUMBER_5: 0, PLUS_1: 30 } } });

        assert.equal(copiesOf(runtime, 'NUMBER_5'), 0);
        assert.equal(copiesOf(runtime, 'PLUS_1'), 30);
        assert.equal(countCards(runtime), 162);
    });

    it('deals the same table whatever order the counts come in', () => {
        const reversed = Object.fromEntries(Object.entries(DEFAULT_DECK).reverse());
        assert.deepEqual(startPlaySkip({ options: { deck: reversed } }).view(1), startPlaySkip().view(1));
    });

    it('refuses counts that are not whole numbers from 0 to 1000, missing cards and unknown ones', () => {
        for (const count of [-1, 1001, 1.5, '3', null, undefined]) {
            assert.match(problemWith({ deck: { ...DEFAULT_DECK, PLUS_1: count } }), /PLUS_1/, String(count));
        }
        assert.match(problemWith({ deck: { ...DEFAULT_DECK, JOKER: 2 } }), /JOKER/);
        for (const deck of [null, [], 'standard', { PLUS_1: 20 }]) {
            assert.isString(problemWith({ deck }));
        }
        assert.match(problemWith({ stepCards: 'yes' }), /stepCards/);
    });

    it('refuses a deck too small to deal, for two players until the count is known', () => {
        const small = { ...DEFAULT_DECK };
        for (let number = 1; number <= 12; number += 1) {
            small[`NUMBER_${number}`] = 4;
        }

        // 48 numbers and 18 +1s: enough for 2 x 30 + 5, not for 3 x 30 + 5.
        assert.isNull(problemWith({ deck: small }));
        assert.match(problemWith({ deck: small }, { playerCount: 3 }), /needs 95 cards for 3 players, but the deck has 66/);
        assert.isNull(problemWith({ deck: small, stockSize: 10 }, { playerCount: 3 }));
        assert.match(problemWith({ deck: { ...small, PLUS_1: 10 } }), /needs 65 cards/);
    });
});
