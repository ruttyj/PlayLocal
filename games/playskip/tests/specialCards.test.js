import { assert } from 'chai';
import { GameRuntime } from '@play/core';
import { playSkip, PlaySkipErrors } from '../src/index.js';
import {
    OPERATIONS,
    MAX_AMOUNT,
    MAX_DECK_SIZE,
    parseSpecialKey,
    playResult,
    specialCardsIn,
    specialKey,
    specialLabel,
} from '../src/specialCards.js';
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
const { PLUS_2, MINUS_1, ...ORDINARY_DECK } = DEFAULT_DECK;
const PILE_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const BAD_KEYS = [
    'POWER_2', 'PLUS_0', 'DIVIDE_0', 'PLUS_100', 'PLUS_-1', 'MINUS_-1', 'TIMES_1.5', 'TIMES_02', 'TIMES_1e1',
    'TIMES_', 'TIMES', '_2', 'times_2', 'TIMES_2 ', ' TIMES_2', 'TIMES_2\n', 'NUMBER_13', 'JOKER', '',
    '__proto__', 'constructor', 'toString', 'hasOwnProperty',
];

// The ordinary cards and these special ones, turned on: startWithCards({ TIMES_2: 3 }).
const startWithCards = (specialCounts, overrides = {}) => {
    const { options, ...others } = overrides;
    return startPlaySkip({
        options: { stepCards: true, deck: { ...ORDINARY_DECK, ...specialCounts }, ...options },
        ...others,
    });
};

// Where every card is: a Map of card id -> zone id. Throws when a card is in two places.
const placesOfCards = (runtime) => {
    const { zones } = runtime.getStateForTests();
    const places = new Map();
    for (const zoneId of zones.zoneIds()) {
        for (const cardId of zones.cardsIn(zoneId)) {
            assert.isFalse(places.has(cardId), `card ${cardId} is in two places`);
            places.set(cardId, zoneId);
        }
    }
    return places;
};

const wasCleared = (result) => {
    return result.events.some(event => event.type === 'buildPileCleared');
};

// Plays the special card from player 1's hand onto build pile 1, built up to `from`.
const playSpecialOn = (from, key) => {
    const runtime = startWithCards({ [key]: 5 });
    buildPileForTests(runtime, 1, from);
    const [special] = setHandForTests(runtime, 1, [key, 'NUMBER_7']);
    const pileBefore = runtime.getStateForTests().zones.cardsIn('build:1');
    const cardCount = placesOfCards(runtime).size;

    const result = expectOk(playCard(runtime, 1, special, 1));

    const places = placesOfCards(runtime);
    assert.equal(places.size, cardCount, 'no card is lost');
    return { runtime, result, special, pileBefore, places, view: runtime.view(1) };
};

// Plays the card on a pile at `from` and checks the table against what playResult promises, with
// every card accounted for.
const checkPlayOnTable = (from, key, { value, isComplete }) => {
    const { runtime, result, special, pileBefore, places, view } = playSpecialOn(from, key);
    const label = `${key} on ${from}`;
    const isEmptied = value === 0 || value === 12;

    assert.equal(view.buildPiles[0].value, isEmptied ? 0 : value, label);
    assert.equal(wasCleared(result), isComplete, label);

    // The cards already there leave when the pile completes or empties. The card just played
    // leaves with them unless the pile goes on from it.
    const isPileGone = isComplete || isEmptied;
    for (const cardId of pileBefore) {
        assert.equal(places.get(cardId), isPileGone ? 'deck' : 'build:1', label);
    }
    assert.equal(places.get(special), isEmptied ? 'deck' : 'build:1', label);
    assert.equal(runtime.getStateForTests().cards.get(special).state.playedAs, isEmptied ? null : value, label);
};

// The build piles player 1 is offered for the card, such as [1, 3]; [] when it fits none.
const pilesOffered = (runtime, cardId) => {
    return runtime.legalMoves(1)
        .filter(move => move.command.type === 'playCard' && move.command.cardId === cardId)
        .map(move => move.command.buildPile);
};

const expectNoPlayOn = (from, key) => {
    const runtime = startWithCards({ [key]: 5 });
    buildPileForTests(runtime, 1, from);
    const [special] = setHandForTests(runtime, 1, [key, 'NUMBER_7']);

    assert.notInclude(pilesOffered(runtime, special), 1, `${key} on ${from}`);
    expectRefused(playCard(runtime, 1, special, 1), PlaySkipErrors.CARD_CANT_DO_THAT);
};

describe('PlaySkip: special cards', () => {
    describe('keys', () => {
        it('reads back every card it can name, by operation and amount', () => {
            for (const operation of Object.keys(OPERATIONS)) {
                for (let amount = 1; amount <= MAX_AMOUNT; amount += 1) {
                    assert.deepEqual(parseSpecialKey(specialKey({ operation, amount })), { operation, amount });
                }
            }
            assert.equal(specialKey({ operation: 'PLUS', amount: 2 }), 'PLUS_2');
            assert.deepEqual(['PLUS_3', 'MINUS_4', 'TIMES_2', 'DIVIDE_12'].map(key => specialLabel(parseSpecialKey(key))), ['+3', '−4', '×2', '÷12']);
        });

        it('refuses anything else', () => {
            for (const key of [...BAD_KEYS, ...Object.keys(ORDINARY_DECK)]) {
                assert.isNull(parseSpecialKey(key), JSON.stringify(key));
            }
        });

        it('lists a deck\'s special cards by operation, then by amount as a number', () => {
            const deck = { DIVIDE_3: 1, WILD: 4, PLUS_10: 1, TIMES_2: 1, MINUS_1: 1, NUMBER_4: 2, PLUS_2: 1 };
            assert.deepEqual(specialCardsIn(deck).map(card => card.key), ['PLUS_2', 'PLUS_10', 'MINUS_1', 'TIMES_2', 'DIVIDE_3']);
        });
    });

    describe('what a card makes of a pile', () => {
        // The pile's number after each card is played on 0, 1, ... 11, or null where it can't be
        // played. 12 is a full pile, and `completesFrom` the first value from which the pile gets
        // that far.
        const cases = [
            { key: 'PLUS_3', results: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2], completesFrom: 9 },
            { key: 'PLUS_14', results: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1], completesFrom: 0 },
            { key: 'PLUS_24', results: [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], completesFrom: 0 },
            { key: 'MINUS_4', results: [8, 9, 10, 11, 0, 1, 2, 3, 4, 5, 6, 7], completesFrom: 12 },
            { key: 'MINUS_15', results: [9, 10, 11, 0, 1, 2, 3, 4, 5, 6, 7, 8], completesFrom: 12 },
            { key: 'TIMES_1', results: [null, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], completesFrom: 12 },
            { key: 'TIMES_2', results: [null, 2, 4, 6, 8, 10, 12, 2, 4, 6, 8, 10], completesFrom: 6 },
            { key: 'TIMES_3', results: [null, 3, 6, 9, 12, 3, 6, 9, 12, 3, 6, 9], completesFrom: 4 },
            { key: 'DIVIDE_2', results: [null, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5], completesFrom: 12 },
            { key: 'DIVIDE_99', results: [null, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], completesFrom: 12 },
        ];

        for (const { key, results, completesFrom } of cases) {
            it(`${specialLabel(parseSpecialKey(key))} from every value`, () => {
                for (const from of PILE_VALUES) {
                    if (results[from] === null) {
                        expectNoPlayOn(from, key);
                        continue;
                    }

                    const expected = { value: results[from], isComplete: from >= completesFrom };
                    assert.deepEqual(playResult(from, parseSpecialKey(key)), expected, `on ${from}`);

                    checkPlayOnTable(from, key, expected);
                }
            });
        }

        it('any other card moves the pile on by 1', () => {
            for (const from of PILE_VALUES) {
                const expected = { value: from + 1, isComplete: from === 11 };
                assert.deepEqual(playResult(from, { number: from + 1 }), expected);
                assert.deepEqual(playResult(from, { tags: ['wild'] }), expected);
            }
        });

        it('stays a whole number from 0 to 12 for every operation and amount', () => {
            for (const operation of Object.keys(OPERATIONS)) {
                for (let amount = 1; amount <= MAX_AMOUNT; amount += 1) {
                    for (const from of PILE_VALUES) {
                        const { value, isComplete } = playResult(from, { operation, amount });
                        const label = `${operation} ${amount} on ${from} is ${value}`;
                        assert.isTrue(Number.isInteger(value) && value >= 0 && value <= 12, label);
                        assert.isFalse(Object.is(value, -0), label);
                        assert.isTrue(value !== 12 || isComplete, label);
                    }
                }
            }
        });
    });

    describe('on the table', () => {
        it('tells the client what the card is, for the cards in the deck only', () => {
            const { definitions } = startWithCards({ TIMES_2: 3, DIVIDE_3: 0 }).view(1);
            assert.deepEqual(definitions.TIMES_2, { tags: ['special'], operation: 'TIMES', amount: 2 });
            assert.notProperty(definitions, 'DIVIDE_3');
            assert.notProperty(definitions, 'PLUS_2');
        });

        it('the pile goes on from what the card made it', () => {
            const { runtime, special } = playSpecialOn(7, 'TIMES_3');
            assert.deepEqual(runtime.view(1).zones['build:1'].cards, [{ id: special, key: 'TIMES_3', playedAs: 9 }]);

            const [ten] = setHandForTests(runtime, 1, ['NUMBER_10', 'NUMBER_7']);
            expectOk(playCard(runtime, 1, ten, 1));
            assert.equal(runtime.view(1).buildPiles[0].value, 10);
        });

        it('+ and − fit every pile, the empty ones too', () => {
            for (const key of ['PLUS_2', 'MINUS_1']) {
                const runtime = startWithCards({ [key]: 5 });
                buildPileForTests(runtime, 3, 5);
                const [special] = setHandForTests(runtime, 1, [key, 'NUMBER_7']);

                assert.deepEqual(pilesOffered(runtime, special), [1, 2, 3, 4], key);
            }
        });

        for (const key of ['TIMES_2', 'DIVIDE_2']) {
            it(`${key} is only offered on a pile with cards, and refused on an empty one`, () => {
                const runtime = startWithCards({ [key]: 5 });
                const [special] = setHandForTests(runtime, 1, [key, 'NUMBER_7']);
                assert.deepEqual(pilesOffered(runtime, special), []);

                buildPileForTests(runtime, 3, 5);
                assert.deepEqual(pilesOffered(runtime, special), [3]);
                const { error } = expectRefused(playCard(runtime, 1, special, 1), PlaySkipErrors.CARD_CANT_DO_THAT);
                assert.include(error.message, 'empty');
                expectOk(playCard(runtime, 1, special, 3));
            });

            it(`${key} on top of the stock is refused again on a pile that has just gone back to 0`, () => {
                for (const [from, emptier] of [[1, 'MINUS_1'], [1, 'DIVIDE_5'], [10, 'PLUS_2']]) {
                    const runtime = startWithCards({ [key]: 5, [emptier]: 5 });
                    buildPileForTests(runtime, 1, from);
                    const special = moveCardForTests(runtime, key, 'deck', 'stock:1');
                    const [emptying] = setHandForTests(runtime, 1, [emptier, 'NUMBER_7']);
                    assert.deepEqual(pilesOffered(runtime, special), [1], emptier);

                    expectOk(playCard(runtime, 1, emptying, 1));

                    assert.deepEqual(pilesOffered(runtime, special), [], emptier);
                    expectRefused(playCard(runtime, 1, special, 1), PlaySkipErrors.CARD_CANT_DO_THAT);
                }
            });
        }

        // The winning card ends the match before its pile is settled, so it shows what it made.
        for (const [from, key, value] of [[8, 'TIMES_3', 12], [7, 'TIMES_2', 2], [1, 'DIVIDE_2', 0]]) {
            it(`${key} on ${from} wins as the last stock card, showing ${value}`, () => {
                const runtime = startWithCards({ [key]: 5 }, { options: { stockSize: 1 } });
                const state = runtime.getStateForTests();
                state.zones.move(state.zones.topCard('stock:1'), 'deck', { emit() {} });
                const lastCard = moveCardForTests(runtime, key, 'deck', 'stock:1');
                buildPileForTests(runtime, 2, from);

                expectOk(playCard(runtime, 1, lastCard, 2));

                assert.deepEqual(runtime.outcome().winners, [1]);
                assert.equal(runtime.view(1).buildPiles[1].value, value);
            });
        }
    });

    describe('in the host\'s deck', () => {
        const problemWith = (deck, options = {}) => {
            return playSkip.validateOptions({ ...playSkip.defaultOptions, stepCards: true, deck, ...options });
        };

        it('takes any special cards, or none', () => {
            assert.isNull(problemWith(ORDINARY_DECK));
            assert.isNull(problemWith({ ...ORDINARY_DECK, PLUS_1: 1, PLUS_99: 2, MINUS_4: 3, TIMES_12: 4, DIVIDE_2: 0 }));

            const everyCard = { ...ORDINARY_DECK };
            for (const operation of Object.keys(OPERATIONS)) {
                for (let amount = 1; amount <= MAX_AMOUNT; amount += 1) {
                    everyCard[specialKey({ operation, amount })] = 1;
                }
            }
            assert.isNull(problemWith(everyCard));
        });

        it('takes a preset saved when +2 and -1 were the only special cards, and deals the same ids', () => {
            const runtime = startPlaySkip({ options: { stepCards: true, deck: DEFAULT_DECK } });
            const keys = runtime.getStateForTests().cards.all().map(card => card.key);

            assert.lengthOf(keys, 180);
            assert.deepEqual(keys.slice(162), [...Array(PLUS_2).fill('PLUS_2'), ...Array(MINUS_1).fill('MINUS_1')]);
        });

        it('refuses a key that is not a card, whatever object it could be found on', () => {
            for (const key of BAD_KEYS) {
                // As it arrives: JSON.parse gives even __proto__ a property of its own.
                const deck = JSON.parse(JSON.stringify(ORDINARY_DECK).replace('{', `{${JSON.stringify(key)}:3,`));
                assert.include(problemWith(deck), `no card "${key}"`);
            }
        });

        it('refuses a count that is not a whole number from 0 up', () => {
            for (const count of [-1, 1.5, '3', null, true, 1e300]) {
                assert.match(problemWith({ ...ORDINARY_DECK, TIMES_2: count }), /TIMES_2/, String(count));
            }
        });

        it('still needs every number and the wild', () => {
            for (const key of ['NUMBER_1', 'NUMBER_12', 'WILD']) {
                const { [key]: left, ...deck } = ORDINARY_DECK;
                assert.include(problemWith(deck), key);
            }
        });

        it('holds up to 1000 cards of all kinds, counting the special ones only when they are on', () => {
            const room = MAX_DECK_SIZE - 162;

            assert.isNull(problemWith({ ...ORDINARY_DECK, TIMES_2: room }));
            assert.match(problemWith({ ...ORDINARY_DECK, TIMES_2: room + 1 }), /1001 cards.* 1000/);
            assert.match(problemWith({ ...ORDINARY_DECK, WILD: 18 + room - 5, TIMES_2: 3, DIVIDE_2: 3 }), /1001 cards/);
            assert.isNull(problemWith({ ...ORDINARY_DECK, TIMES_2: room + 1 }, { stepCards: false }));
        });

        it('deals the same table whatever order the counts come in', () => {
            const counts = { PLUS_2: 3, PLUS_10: 2, MINUS_1: 2, TIMES_2: 4, DIVIDE_3: 4 };
            const reversed = Object.fromEntries(Object.entries(counts).reverse());
            assert.deepEqual(startWithCards(reversed).view(1), startWithCards(counts).view(1));
        });
    });

    describe('whole matches', () => {
        const MIXED = { PLUS_2: 6, PLUS_5: 3, MINUS_1: 6, MINUS_4: 3, TIMES_2: 6, TIMES_3: 3, DIVIDE_2: 6, DIVIDE_5: 3 };

        const expectSameAfterLoading = (runtime) => {
            const loaded = GameRuntime.load(playSkip, JSON.parse(JSON.stringify(runtime.save())));
            assert.deepEqual(loaded.view(1), runtime.view(1));
        };

        for (const playerCount of [2, 4, 6]) {
            it(`bots play ${playerCount}-player matches with every operation to the end, and they replay the same`, () => {
                for (let seed = 1; seed <= 5; seed += 1) {
                    const runtime = startWithCards(MIXED, { players: seatPlayers(playerCount), seed: `mixed-${seed}` });

                    playBotGame(runtime);

                    assert.isNotNull(runtime.outcome());
                    assert.equal(placesOfCards(runtime).size, 162 + 36);
                    expectSameAfterLoading(runtime);
                }
            });
        }

        it('bots play a deck of 1000 cards to the end, and it replays the same', () => {
            const deck = { ...MIXED };
            for (const key of Object.keys(ORDINARY_DECK)) {
                deck[key] = 74;
            }
            deck.WILD += MAX_DECK_SIZE - 13 * 74 - 36;
            const runtime = startWithCards(deck, { players: seatPlayers(4) });

            playBotGame(runtime);

            assert.isNotNull(runtime.outcome());
            assert.equal(placesOfCards(runtime).size, MAX_DECK_SIZE);
            expectSameAfterLoading(runtime);
        });
    });
});
