import { assert } from 'chai';
import { GameRuntime } from '@play/core';
import { playSkip, DECK_SIZE } from '../src/index.js';
import {
    NO_EVENTS,
    seatPlayers,
    moveCardForTests,
    setHandForTests,
    playCard,
    discard,
    expectOk,
} from './helpers.js';
import { playBotTurn, playBotGame } from './bot.js';

// Whole matches from fixed seeds: a scripted opening, save and load, and bot games played to
// the end at every table size.

// --- Reading the table ------------------------------------------------

// The keys of the cards in a zone the viewer sees whole, bottom first, numbers shortened:
// ['PLUS_1', '12', '3'].
const keysIn = (view, zoneId) => {
    return view.zones[zoneId].cards.map(card => card.key.replace('NUMBER_', ''));
};

// The id of the first card with this key in a zone the viewer sees whole.
const cardIdIn = (view, zoneId, key) => {
    const card = view.zones[zoneId].cards.find(candidate => candidate.key === key);
    assert.exists(card, `${key} in ${zoneId}`);
    return card.id;
};

const buildValues = (view) => {
    return view.buildPiles.map(pile => pile.value);
};

// --- Checking the table -----------------------------------------------

// Every card is somewhere, and every build pile climbs 1, 2, 3 ... from the bottom.
const checkTableIsSound = (runtime) => {
    const state = runtime.getStateForTests();

    let cardsOnTable = 0;
    for (const zoneId of state.zones.zoneIds()) {
        cardsOnTable += state.zones.count(zoneId);
    }
    assert.equal(cardsOnTable, DECK_SIZE);

    for (const zoneId of state.zones.zoneIdsOfKind('build')) {
        const cardIds = state.zones.cardsIn(zoneId);
        cardIds.forEach((cardId, index) => {
            const card = state.cards.get(cardId);
            const countsAs = card.hasTag('special') ? card.state.playedAs : card.definition.number;
            assert.equal(countsAs, index + 1, `card ${index + 1} of ${zoneId}`);
        });
    }
};

const checkOutcomeIsSound = (runtime, players) => {
    const outcome = runtime.outcome();
    assert.isNotNull(outcome);
    assert.hasAllKeys(outcome.scores, players.map(String));

    const fewest = Math.min(...Object.values(outcome.scores));
    for (const winnerId of outcome.winners) {
        assert.equal(outcome.scores[winnerId], fewest);
    }
};

const reload = (runtime) => {
    const saved = JSON.parse(JSON.stringify(runtime.save()));
    return GameRuntime.load(playSkip, saved);
};

const checkSameMatch = (loaded, runtime, players) => {
    assert.deepEqual(loaded.save(), runtime.save());
    assert.deepEqual(loaded.outcome(), runtime.outcome());
    for (const playerId of players) {
        assert.deepEqual(loaded.view(playerId), runtime.view(playerId));
        assert.deepEqual(loaded.legalActions(playerId), runtime.legalActions(playerId));
    }
};

const startScenario = () => {
    return GameRuntime.create(playSkip, { players: [1, 2], seed: 'scenario-3', options: { stockSize: 5 } });
};

// --- Arranging the opening --------------------------------------------

// Swaps the top cards of a stock pile for these keys (bottom first, so the last is on top),
// keeping its size.
const setStockTopForTests = (runtime, playerId, keys) => {
    const state = runtime.getStateForTests();
    const stockZoneId = `stock:${playerId}`;
    for (let index = 0; index < keys.length; index += 1) {
        state.zones.move(state.zones.topCard(stockZoneId), 'deck', NO_EVENTS);
    }
    for (const key of keys) {
        moveCardForTests(runtime, key, 'deck', stockZoneId);
    }
};

// Puts cards with these keys on top of the deck so they are drawn in this order. Each is taken
// from the bottom of the deck up, so a key that comes twice takes two different cards.
const stackDeckForTests = (runtime, keysInDrawOrder) => {
    for (const key of [...keysInDrawOrder].reverse()) {
        moveCardForTests(runtime, key, 'deck', 'deck');
    }
};

// The opening the scripted turns below are written for: player 1 holds a +1, 12, 3, 2 and 7
// over a 12 on their stock; player 2 has a 2 over a 7 on their stock; the deck then deals
// player 2 a 7, 1, 8, 1, 8 and player 1 a 3, 9, 3, 10.
const startScriptedOpening = () => {
    const runtime = startScenario();
    setHandForTests(runtime, 1, ['PLUS_1', 'NUMBER_12', 'NUMBER_3', 'NUMBER_2', 'NUMBER_7']);
    setStockTopForTests(runtime, 1, ['NUMBER_12']);
    setStockTopForTests(runtime, 2, ['NUMBER_7', 'NUMBER_2']);
    stackDeckForTests(runtime, [
        'NUMBER_7', 'NUMBER_1', 'NUMBER_8', 'NUMBER_1', 'NUMBER_8',
        'NUMBER_3', 'NUMBER_9', 'NUMBER_3', 'NUMBER_10',
    ]);
    return runtime;
};

describe('PlaySkip: scenarios', () => {
    describe('a scripted opening', () => {
        // Recorded from the game's RNG: a change here means saved matches no longer replay, so
        // the game's version must be bumped.
        it('deals the same table every time from seed "scenario-3"', () => {
            const view = startScenario().view(1);

            assert.deepEqual(keysIn(view, 'hand:1'), ['11', '11', '4', '2', '1']);
            assert.equal(view.zones['stock:1'].top.key, 'NUMBER_5');
            assert.equal(view.zones['stock:2'].top.key, 'NUMBER_4');
        });

        it('plays two turns through to the expected table', () => {
            const runtime = startScriptedOpening();

            // Player 1: a +1 as 1, then 2 and 3 from the hand onto build pile 1; discard the 7.
            let view = runtime.view(1);
            expectOk(playCard(runtime, 1, cardIdIn(view, 'hand:1', 'PLUS_1'), 1));
            expectOk(playCard(runtime, 1, cardIdIn(view, 'hand:1', 'NUMBER_2'), 1));
            expectOk(playCard(runtime, 1, cardIdIn(view, 'hand:1', 'NUMBER_3'), 1));
            expectOk(discard(runtime, 1, cardIdIn(view, 'hand:1', 'NUMBER_7'), 1));

            // Player 2 draws five: a 1 starts build pile 2, the 2 on their stock follows it, and
            // the other 1 starts build pile 3; they discard an 8.
            view = runtime.view(2);
            assert.deepEqual(keysIn(view, 'hand:2'), ['7', '1', '8', '1', '8']);
            const [firstOne, secondOne] = view.zones['hand:2'].cards
                .filter(card => card.key === 'NUMBER_1')
                .map(card => card.id);
            expectOk(playCard(runtime, 2, firstOne, 2));
            expectOk(playCard(runtime, 2, view.zones['stock:2'].top.id, 2));
            expectOk(playCard(runtime, 2, secondOne, 3));
            expectOk(discard(runtime, 2, cardIdIn(view, 'hand:2', 'NUMBER_8'), 2));

            view = runtime.view(1);
            assert.deepEqual(buildValues(view), [3, 2, 1, 0]);
            assert.deepEqual(keysIn(view, 'build:1'), ['PLUS_1', '2', '3']);
            assert.deepEqual(keysIn(view, 'discard:1:1'), ['7']);
            assert.deepEqual(keysIn(view, 'discard:2:2'), ['8']);
            assert.equal(view.zones['stock:2'].count, 4);
            assert.equal(view.zones['stock:2'].top.key, 'NUMBER_7');
            assert.deepEqual(keysIn(view, 'hand:1'), ['12', '3', '9', '3', '10']);
            assert.deepEqual(view.zones['hand:2'], { count: 2 });
            assert.deepEqual(view.turn, { playerId: 1, phase: 'play' });
            assert.lengthOf(runtime.save().commands, 8);
            checkTableIsSound(runtime);
        });
    });

    describe('saving and loading', () => {
        it('replays a save part-way through a match to the same table, and both play on alike', () => {
            const players = [1, 2, 3];
            const runtime = GameRuntime.create(playSkip, { players, seed: 'save-me' });
            for (let turn = 0; turn < 20; turn += 1) {
                playBotTurn(runtime, turn);
            }

            const loaded = reload(runtime);
            checkSameMatch(loaded, runtime, players);

            for (let turn = 20; turn < 30; turn += 1) {
                playBotTurn(runtime, turn);
                playBotTurn(loaded, turn);
            }
            checkSameMatch(loaded, runtime, players);
        });

        it('replays a finished match to the same outcome, from a number seed', () => {
            const players = [1, 2];
            const runtime = GameRuntime.create(playSkip, { players, seed: 2026, options: { stockSize: 10 } });
            playBotGame(runtime);

            const loaded = reload(runtime);

            checkSameMatch(loaded, runtime, players);
            assert.deepEqual(loaded.save().options, { ...playSkip.defaultOptions, stockSize: 10 });
        });
    });

    describe('bot matches played to the end', () => {
        for (const playerCount of [2, 3, 4, 5, 6]) {
            for (const seed of ['bot-a', 'bot-b', 'bot-c']) {
                it(`${playerCount} players, seed "${seed}": the match ends with a sound table`, () => {
                    const players = seatPlayers(playerCount);
                    const runtime = GameRuntime.create(playSkip, { players, seed });

                    playBotGame(runtime);

                    checkOutcomeIsSound(runtime, players);
                    checkTableIsSound(runtime);
                });
            }
        }

        it('plays the same match from the same seed: seed "a" with two players', () => {
            const runtime = GameRuntime.create(playSkip, { players: [1, 2], seed: 'a' });

            const { turns, commands } = playBotGame(runtime);

            assert.deepEqual(runtime.outcome(), { winners: [1], scores: { 1: 0, 2: 16 } });
            assert.equal(turns, 59);
            assert.equal(commands, 246);
        });

        it('ends a match the bots block, seed "d" with four players, on the fewest stock cards', () => {
            const runtime = GameRuntime.create(playSkip, { players: [1, 2, 3, 4], seed: 'd' });

            playBotGame(runtime);

            assert.deepEqual(runtime.outcome(), { winners: [1], scores: { 1: 24, 2: 28, 3: 27, 4: 25 } });
            assert.equal(runtime.view(1).zones.deck.count, 0);
            checkTableIsSound(runtime);
        });
    });
});
