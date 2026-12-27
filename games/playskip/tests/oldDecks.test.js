import { assert } from 'chai';
import { GameRuntime } from '@play/core';
import { playSkip } from '../src/index.js';
import { replaceWilds } from '../src/specialCards.js';
import { startPlaySkip } from './helpers.js';
import { playBotGame, playBotTurn } from './bot.js';

// Decks, rooms and matches saved before the +1 took the place of the wild (see replaceWilds).

const { deck: DEFAULT_DECK } = playSkip.defaultOptions;

// The default deck as it was saved then.
const OLD_DECK = {
    NUMBER_1: 12, NUMBER_2: 12, NUMBER_3: 12, NUMBER_4: 12, NUMBER_5: 12, NUMBER_6: 12,
    NUMBER_7: 12, NUMBER_8: 12, NUMBER_9: 12, NUMBER_10: 12, NUMBER_11: 12, NUMBER_12: 12,
    WILD: 18, PLUS_2: 12, MINUS_1: 6,
};

// The key of every card dealt, in the order of the card ids.
const keysById = (options) => {
    return startPlaySkip({ options }).getStateForTests().cards.all().map(card => card.key);
};

const checkSameTable = (loaded, runtime, players) => {
    assert.deepEqual(loaded.outcome(), runtime.outcome());
    for (const playerId of players) {
        assert.deepEqual(loaded.view(playerId), runtime.view(playerId));
    }
};

describe('PlaySkip: decks saved with wilds', () => {
    describe('replaceWilds', () => {
        it('counts as many +1s, without changing the options it was given', () => {
            const options = { stockSize: 10, stepCards: true, deck: { ...OLD_DECK, WILD: 7 } };
            const given = structuredClone(options);

            assert.deepEqual(replaceWilds(options), { stockSize: 10, stepCards: true, deck: { ...DEFAULT_DECK, PLUS_1: 7 } });
            assert.deepEqual(options, given);
        });

        it('adds the +1s the host had made, if they were dealt', () => {
            const deck = { ...OLD_DECK, PLUS_1: 4 };

            assert.deepEqual(replaceWilds({ stepCards: true, deck }).deck, { ...DEFAULT_DECK, PLUS_1: 22 });
            assert.deepEqual(replaceWilds({ stepCards: false, deck }).deck, { ...DEFAULT_DECK, PLUS_1: 18 });
        });

        it('leaves any other options as they are', () => {
            for (const deck of [DEFAULT_DECK, undefined, null, [], 'WILD']) {
                const options = { stepCards: true, deck };
                assert.equal(replaceWilds(options), options);
            }
        });
    });

    it('are valid, and checked like any other deck', () => {
        const problemWith = (deck) => {
            return playSkip.validateOptions({ ...playSkip.defaultOptions, stepCards: true, deck }, { playerCount: 4 });
        };

        assert.isNull(problemWith(OLD_DECK));
        assert.match(problemWith({ ...OLD_DECK, WILD: 1.5 }), /PLUS_1/);
        assert.match(problemWith({ ...OLD_DECK, WILD: 839 }), /1001 cards/);
    });

    it('deal +1s with the card ids the wilds had: after the numbers, before the other special cards', () => {
        for (const stepCards of [false, true]) {
            const keys = keysById({ stepCards, deck: OLD_DECK });
            assert.deepEqual(keys, keysById({ stepCards, deck: DEFAULT_DECK }));
            assert.deepEqual(keys.slice(144, 162), Array(18).fill('PLUS_1'));
        }

        // The host's own +1s were the first of the special cards.
        const keys = keysById({ stepCards: true, deck: { ...OLD_DECK, PLUS_1: 4 } });
        assert.deepEqual(keys.slice(144, 167), [...Array(22).fill('PLUS_1'), 'PLUS_2']);
    });

    it('replay a match to the same table', () => {
        const players = [1, 2, 3];
        const runtime = startPlaySkip({ players, options: { stepCards: true } });
        for (let turn = 0; turn < 20; turn += 1) {
            playBotTurn(runtime, turn);
        }
        const saved = JSON.parse(JSON.stringify(runtime.save()));
        const { cards } = runtime.getStateForTests();
        const playedKeys = saved.commands.filter(({ type }) => type === 'playCard').map(({ cardId }) => cards.get(cardId).key);
        assert.include(playedKeys, 'PLUS_1');

        const loaded = GameRuntime.load(playSkip, { ...saved, options: { ...saved.options, deck: OLD_DECK } });

        checkSameTable(loaded, runtime, players);

        playBotGame(runtime);
        playBotGame(loaded);
        checkSameTable(loaded, runtime, players);
    });
});
