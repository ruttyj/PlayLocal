import { assert } from 'chai';
import { CoreEvent, GameRuntime, RandomNumberGen } from '@play/core';
import { findBadMoves } from '@play/core/testing';
import { playSkip, PlaySkipErrors } from '../src/index.js';
import {
    startPlaySkip,
    seatPlayers,
    moveCardForTests,
    emptyZoneForTests,
    buildPileForTests,
    setHandForTests,
    playCard,
    discard,
    endTurn,
    askUndo,
    answerUndo,
    expectOk,
    expectRefused,
    shownCardIds,
} from './helpers.js';

// Taking back plays (src/undo.js).

const { PLUS_2, MINUS_1, ...ORDINARY_DECK } = playSkip.defaultOptions.deck;
const SPECIAL_CARDS = { PLUS_2: 8, PLUS_12: 4, MINUS_1: 8, MINUS_12: 4, TIMES_2: 8, DIVIDE_2: 8, PLUS_OR_MINUS_2: 8 };

// Other numbers of cards in hand and discard piles than the usual 5 and 4, as well as those.
const TABLE_SIZES = [
    { handSize: 5, discardPiles: 4 },
    { handSize: 3, discardPiles: 1 },
    { handSize: 10, discardPiles: 6 },
];

// --- Arranging the table ----------------------------------------------

// A match with special cards. Player 1's stock shows a 9, so no test depends on the card dealt there.
const startMatch = ({ options, ...overrides } = {}) => {
    const deck = { ...ORDINARY_DECK, ...SPECIAL_CARDS };
    const runtime = startPlaySkip({ options: { stepCards: true, deck, ...options }, ...overrides });
    moveCardForTests(runtime, 'NUMBER_9', 'deck', 'stock:1');
    return runtime;
};

// Puts cards on a build pile as if they had been played there, bottom first: [[key, playedAs?], ...].
const stackPile = (runtime, buildPile, cards) => {
    for (const [key, playedAs] of cards) {
        const cardId = moveCardForTests(runtime, key, 'deck', `build:${buildPile}`);
        if (playedAs !== undefined) {
            runtime.getStateForTests().cards.get(cardId).state.playedAs = playedAs;
        }
    }
};

const AT_1 = [['PLUS_2', 2], ['MINUS_1', 1]];
const AT_6 = [['PLUS_1', 1], ['PLUS_2', 3], ['NUMBER_4'], ['NUMBER_5'], ['PLUS_1', 6]];
const AT_11 = [...AT_6, ['NUMBER_7'], ['PLUS_2', 9], ['NUMBER_10'], ['PLUS_1', 11]];

// --- Comparing --------------------------------------------------------

// What a play changes: the cards in every zone, in order, with what each counts as, and whether the
// turn has made progress. The deck's cards are in id order: a play that clears a pile shuffles them,
// and taking it back leaves them as they are.
const tableOf = (runtime) => {
    const { cards, zones, turn } = runtime.getStateForTests();
    const table = { madeProgress: turn.madeProgress };
    for (const zoneId of zones.zoneIds()) {
        table[zoneId] = zones.cardsIn(zoneId).map(cardId => ({ cardId, playedAs: cards.get(cardId).state.playedAs }));
    }
    table.deck.sort((first, second) => first.cardId - second.cardId);
    return table;
};

const everySeat = (runtime) => {
    const { players } = runtime.getStateForTests();
    return players.map(playerId => ({ view: runtime.view(playerId), moves: runtime.legalMoves(playerId) }));
};

const expectSameTable = (runtime, expected) => {
    assert.deepEqual({ table: tableOf(runtime), seats: everySeat(runtime) }, expected);
};

// --- Asking and answering ---------------------------------------------

const otherPlayers = (runtime) => {
    const { players, turn } = runtime.getStateForTests();
    return players.filter(playerId => playerId !== turn.playerId);
};

// The player on turn asks, and everyone else approves. Returns the last approval's result.
const takeBack = (runtime) => {
    let result = expectOk(askUndo(runtime, runtime.getStateForTests().turn.playerId));
    for (const playerId of otherPlayers(runtime)) {
        result = expectOk(answerUndo(runtime, playerId, true));
    }
    return result;
};

// Plays the card (a ± as `operation`) and takes it back, and checks that nothing is left of it, for
// anyone.
const expectNoTraceAfterUndo = (runtime, cardId, buildPile, operation) => {
    const before = { table: tableOf(runtime), seats: everySeat(runtime) };
    expectOk(playCard(runtime, 1, cardId, buildPile, operation));
    assert.notDeepEqual(tableOf(runtime), before.table);

    takeBack(runtime);

    expectSameTable(runtime, before);
};

describe('PlaySkip: taking back a play', () => {
    describe('puts everything back as it was', () => {
        const PLAYS = [
            ['a number', AT_6, 'NUMBER_7'],
            ['a +1', AT_6, 'PLUS_1'],
            ['a −1', AT_6, 'MINUS_1'],
            ['the first card of a pile', [], 'NUMBER_1'],
            ['a −1 on an empty pile, which makes it 11', [], 'MINUS_1'],
            ['a 12', AT_11, 'NUMBER_12'],
            ['a +1 as 12', AT_11, 'PLUS_1'],
            ['a ×2 landing on 12', AT_6, 'TIMES_2'],
            ['a +2 going past 12, which starts the next pile', AT_11, 'PLUS_2'],
            ['a ×2 going past 12', AT_11, 'TIMES_2'],
            ['a −1 emptying a pile', AT_1, 'MINUS_1'],
            ['a ÷2 emptying a pile', AT_1, 'DIVIDE_2'],
            ['a +12 on an empty pile, which goes straight to the deck', [], 'PLUS_12'],
            ['a −12 on an empty pile, which goes straight to the deck', [], 'MINUS_12'],
            ['a ±2 as −2', AT_6, 'PLUS_OR_MINUS_2', 'MINUS'],
            ['a ±2 as −2 on an empty pile, which makes it 10', [], 'PLUS_OR_MINUS_2', 'MINUS'],
            ['a ±2 as +2 going past 12, which starts the next pile', AT_11, 'PLUS_OR_MINUS_2', 'PLUS'],
        ];

        for (const [what, pile, key, operation] of PLAYS) {
            it(`${what}, played from the hand`, () => {
                for (const options of TABLE_SIZES) {
                    const runtime = startMatch({ options });
                    stackPile(runtime, 2, pile);
                    // In the middle, so the hand's order shows too.
                    const [, cardId] = setHandForTests(runtime, 1, ['NUMBER_3', key, 'NUMBER_8']);

                    expectNoTraceAfterUndo(runtime, cardId, 2, operation);
                }
            });

            it(`${what}, played from a discard pile`, () => {
                for (const options of TABLE_SIZES) {
                    const runtime = startMatch({ options });
                    stackPile(runtime, 2, pile);
                    const discardPile = `discard:1:${options.discardPiles}`;
                    moveCardForTests(runtime, 'NUMBER_8', 'deck', discardPile);
                    const cardId = moveCardForTests(runtime, key, 'deck', discardPile);

                    expectNoTraceAfterUndo(runtime, cardId, 2, operation);
                }
            });
        }

        it('leaves the deck in the order it is in, without the cards that came out', () => {
            const runtime = startMatch();
            stackPile(runtime, 1, AT_11);
            const [twelve] = setHandForTests(runtime, 1, ['NUMBER_12', 'NUMBER_8']);
            const { zones } = runtime.getStateForTests();
            const pileBefore = zones.cardsIn('build:1');
            expectOk(playCard(runtime, 1, twelve, 1));
            const deckAfterPlay = zones.cardsIn('deck');

            takeBack(runtime);

            const cameOut = [...pileBefore, twelve];
            assert.deepEqual(zones.cardsIn('deck'), deckAfterPlay.filter(cardId => !cameOut.includes(cardId)));
        });

        it('lets the card be played again somewhere else, and taken back again', () => {
            const runtime = startMatch();
            const [one] = setHandForTests(runtime, 1, ['NUMBER_1', 'NUMBER_8']);

            expectNoTraceAfterUndo(runtime, one, 1);
            expectNoTraceAfterUndo(runtime, one, 3);
        });

        it('lets a ± be played the other way, and names it as the card it is', () => {
            const runtime = startMatch();
            stackPile(runtime, 1, AT_6);
            const [plusOrMinus] = setHandForTests(runtime, 1, ['PLUS_OR_MINUS_2', 'NUMBER_8']);

            expectNoTraceAfterUndo(runtime, plusOrMinus, 1, 'MINUS');
            expectOk(playCard(runtime, 1, plusOrMinus, 1, 'PLUS'));

            assert.equal(runtime.view(1).buildPiles[0].value, 8);
            expectOk(askUndo(runtime, 1));
            assert.deepEqual(runtime.view(2).undoRequest.card, { id: plusOrMinus, key: 'PLUS_OR_MINUS_2' });
        });
    });

    describe('one play at a time', () => {
        it('goes back to the start of the turn, in every seat\'s view', () => {
            const runtime = startMatch({ players: [1, 2, 3], options: { discardPiles: 2 } });
            stackPile(runtime, 1, AT_11);
            const [twelve, plusOne] = setHandForTests(runtime, 1, ['NUMBER_12', 'PLUS_1', 'NUMBER_8']);
            const two = moveCardForTests(runtime, 'NUMBER_2', 'deck', 'discard:1:2');

            const before = [];
            for (const cardId of [twelve, plusOne, two]) {
                before.push({ table: tableOf(runtime), seats: everySeat(runtime) });
                expectOk(playCard(runtime, 1, cardId, 1));
            }

            while (before.length > 0) {
                takeBack(runtime);
                expectSameTable(runtime, before.pop());
            }
            expectRefused(askUndo(runtime, 1), PlaySkipErrors.NOTHING_TO_UNDO);
        });
    });

    describe('a play that showed new cards', () => {
        it('from the stock pile stays, with every play before it', () => {
            const runtime = startMatch();
            const two = moveCardForTests(runtime, 'NUMBER_2', 'deck', 'stock:1');
            const [one, three] = setHandForTests(runtime, 1, ['NUMBER_1', 'NUMBER_3', 'NUMBER_8']);
            expectOk(playCard(runtime, 1, one, 1));
            expectOk(playCard(runtime, 1, two, 1));

            assert.notInclude(runtime.legalActions(1), 'askUndo');
            expectRefused(askUndo(runtime, 1), PlaySkipErrors.NOTHING_TO_UNDO);

            // Plays after it can still go back, but no further than it.
            expectNoTraceAfterUndo(runtime, three, 1);
            expectRefused(askUndo(runtime, 1), PlaySkipErrors.NOTHING_TO_UNDO);
        });

        for (const handSize of [1, 5, 10]) {
            it(`by emptying a hand that fills up to ${handSize} again stays, with every play before it`, () => {
                const runtime = startMatch({ options: { handSize } });
                const one = moveCardForTests(runtime, 'NUMBER_1', 'deck', 'discard:1:1');
                const [two] = setHandForTests(runtime, 1, ['NUMBER_2']);
                expectOk(playCard(runtime, 1, one, 1));
                assert.include(runtime.legalActions(1), 'askUndo');

                expectOk(playCard(runtime, 1, two, 1));

                assert.equal(runtime.view(1).zones['hand:1'].count, handSize);
                assert.notInclude(runtime.legalActions(1), 'askUndo');
                expectRefused(askUndo(runtime, 1), PlaySkipErrors.NOTHING_TO_UNDO);
            });
        }

        it('stays even when the deck had only one card left to draw', () => {
            const runtime = startMatch();
            const [one] = setHandForTests(runtime, 1, ['NUMBER_1']);
            emptyZoneForTests(runtime, 'deck', 'discard:2:1');
            moveCardForTests(runtime, 'NUMBER_4', 'discard:2:1', 'deck');

            expectOk(playCard(runtime, 1, one, 1));

            assert.equal(runtime.view(1).zones['hand:1'].count, 1);
            expectRefused(askUndo(runtime, 1), PlaySkipErrors.NOTHING_TO_UNDO);
        });

        it('stays when the pile it completed is what the empty hand drew from', () => {
            const runtime = startMatch();
            buildPileForTests(runtime, 1, 11);
            const twelve = moveCardForTests(runtime, 'NUMBER_12', 'deck', 'discard:1:1');
            emptyZoneForTests(runtime, 'hand:1', 'deck');
            emptyZoneForTests(runtime, 'deck', 'discard:2:1');

            expectOk(playCard(runtime, 1, twelve, 1));

            assert.equal(runtime.view(1).zones['hand:1'].count, 5);
            expectRefused(askUndo(runtime, 1), PlaySkipErrors.NOTHING_TO_UNDO);
        });

        it('but one that emptied the hand with nothing left to draw can go back', () => {
            const runtime = startMatch();
            const [one] = setHandForTests(runtime, 1, ['NUMBER_1']);
            emptyZoneForTests(runtime, 'deck', 'discard:2:1');

            expectNoTraceAfterUndo(runtime, one, 1);
        });
    });

    describe('the end of the turn', () => {
        it('leaves its plays standing: only the player on turn may ask, and only about this turn', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            const [one, eight] = setHandForTests(runtime, 1, ['NUMBER_1', 'NUMBER_8', 'NUMBER_9']);
            expectOk(playCard(runtime, 1, one, 1));
            expectOk(discard(runtime, 1, eight, 1));

            expectRefused(askUndo(runtime, 1), PlaySkipErrors.NOT_YOUR_TURN);
            expectRefused(askUndo(runtime, 2), PlaySkipErrors.NOTHING_TO_UNDO);
            expectRefused(askUndo(runtime, 3), PlaySkipErrors.NOT_YOUR_TURN);
        });
    });

    // Player 1 has played a 1 and then a 2 onto pile 1, and may still play a 3.
    const startWithTwoPlays = (overrides) => {
        const runtime = startMatch(overrides);
        const [one, two, three, eight] = setHandForTests(runtime, 1, ['NUMBER_1', 'NUMBER_2', 'NUMBER_3', 'NUMBER_8']);
        expectOk(playCard(runtime, 1, one, 1));
        expectOk(playCard(runtime, 1, two, 1));
        return { runtime, one, two, three, eight };
    };

    describe('approval', () => {
        for (const playerCount of [2, 3, 6]) {
            it(`needs everyone else at a table of ${playerCount}, in any order, and then the play goes back at once`, () => {
                const { runtime, two } = startWithTwoPlays({ players: seatPlayers(playerCount) });
                const asked = expectOk(askUndo(runtime, 1));
                assert.deepEqual(asked.events, [{ type: 'undoAsked', playerId: 1, cardId: two, buildPile: 1 }]);

                const waitingFor = seatPlayers(playerCount).slice(1);
                const approvedBy = [];
                while (waitingFor.length > 0) {
                    for (const viewerId of seatPlayers(playerCount)) {
                        assert.deepEqual(runtime.view(viewerId).undoRequest, {
                            playerId: 1,
                            card: { id: two, key: 'NUMBER_2' },
                            buildPile: 1,
                            approvedBy,
                            waitingFor,
                        });
                    }
                    assert.equal(runtime.view(1).buildPiles[0].value, 2, 'the play stands until the last approval');

                    const playerId = waitingFor.pop();
                    approvedBy.push(playerId);
                    expectOk(answerUndo(runtime, playerId, true));
                }

                assert.isNull(runtime.view(1).undoRequest);
                assert.equal(runtime.view(1).buildPiles[0].value, 1);
                assert.deepEqual(runtime.view(1).turn, { playerId: 1, phase: 'play' });
            });
        }

        it('is asked of the players before the one on turn as well as those after', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            const [eight] = setHandForTests(runtime, 1, ['NUMBER_8', 'NUMBER_9']);
            expectOk(discard(runtime, 1, eight, 1));
            const [one] = setHandForTests(runtime, 2, ['NUMBER_1', 'NUMBER_8']);
            expectOk(playCard(runtime, 2, one, 1));

            expectOk(askUndo(runtime, 2));

            assert.deepEqual(runtime.view(2).undoRequest.waitingFor, [1, 3]);
        });
    });

    describe('one "no"', () => {
        it('ends the request whoever has approved: the play stands, and can\'t be asked about again', () => {
            const { runtime, two, three } = startWithTwoPlays({ players: [1, 2, 3] });
            const table = tableOf(runtime);
            expectOk(askUndo(runtime, 1));
            expectOk(answerUndo(runtime, 2, true));

            const result = expectOk(answerUndo(runtime, 3, false));

            assert.deepEqual(result.events, [{ type: 'undoAnswered', playerId: 3, approve: false }]);
            assert.deepEqual(tableOf(runtime), table);
            assert.isNull(runtime.view(2).undoRequest);
            assert.notInclude(runtime.legalActions(1), 'askUndo');
            expectRefused(askUndo(runtime, 1), PlaySkipErrors.NOTHING_TO_UNDO);
            expectRefused(answerUndo(runtime, 2, true, two), PlaySkipErrors.REQUEST_NOT_OPEN);

            // A later play can go back, but not the one refused or the one before it.
            expectNoTraceAfterUndo(runtime, three, 1);
            expectRefused(askUndo(runtime, 1), PlaySkipErrors.NOTHING_TO_UNDO);
        });
    });

    describe('carrying on', () => {
        const DROPPED = { type: 'undoDropped', playerId: 1 };

        it('by playing drops the request, and both plays can still go back, the new one first', () => {
            const { runtime, two, three } = startWithTwoPlays({ players: [1, 2, 3] });
            const table = tableOf(runtime);
            expectOk(askUndo(runtime, 1));
            expectOk(answerUndo(runtime, 2, true));

            const result = expectOk(playCard(runtime, 1, three, 1));

            assert.deepInclude(result.events, DROPPED);
            assert.isNull(runtime.view(2).undoRequest);
            expectRefused(answerUndo(runtime, 3, true, two), PlaySkipErrors.REQUEST_NOT_OPEN);

            takeBack(runtime);
            assert.deepEqual(tableOf(runtime), table);
            // Player 2's earlier approval doesn't count: everyone is asked again.
            expectOk(askUndo(runtime, 1));
            assert.deepEqual(runtime.view(1).undoRequest.waitingFor, [2, 3]);
        });

        it('by discarding or ending the turn drops it, and the play stands', () => {
            const finishes = [
                ({ runtime, eight }) => discard(runtime, 1, eight, 1),
                ({ runtime }) => {
                    emptyZoneForTests(runtime, 'hand:1', 'discard:2:1');
                    return endTurn(runtime, 1);
                },
            ];
            for (const finish of finishes) {
                const match = startWithTwoPlays({ players: [1, 2, 3] });
                const { runtime, two } = match;
                expectOk(askUndo(runtime, 1));

                const result = expectOk(finish(match));

                assert.deepInclude(result.events, DROPPED);
                assert.deepEqual(runtime.view(3).turn, { playerId: 2, phase: 'play' });
                assert.isNull(runtime.view(3).undoRequest);
                assert.deepEqual(runtime.legalMoves(3), []);
                assert.equal(runtime.view(3).buildPiles[0].value, 2);
                expectRefused(answerUndo(runtime, 3, true, two), PlaySkipErrors.REQUEST_NOT_OPEN);
            }
        });

        it('by winning drops it', () => {
            const { runtime } = startWithTwoPlays();
            emptyZoneForTests(runtime, 'stock:1', 'deck');
            const three = moveCardForTests(runtime, 'NUMBER_3', 'deck', 'stock:1');
            expectOk(askUndo(runtime, 1));

            expectOk(playCard(runtime, 1, three, 1));

            assert.deepEqual(runtime.outcome().winners, [1]);
            assert.isNull(runtime.view(2).undoRequest);
            assert.deepEqual(runtime.legalMoves(2), []);
            expectRefused(askUndo(runtime, 1), PlaySkipErrors.GAME_OVER);
        });

        it('leaves no way for a late answer to count for the next request', () => {
            const { runtime, two, three } = startWithTwoPlays();
            expectOk(askUndo(runtime, 1));
            expectOk(playCard(runtime, 1, three, 1));
            expectOk(askUndo(runtime, 1));

            expectRefused(answerUndo(runtime, 2, true, two), PlaySkipErrors.REQUEST_NOT_OPEN);
            assert.equal(runtime.view(1).buildPiles[0].value, 3);

            expectOk(answerUndo(runtime, 2, true, three));
            assert.equal(runtime.view(1).buildPiles[0].value, 2);
        });
    });

    describe('refuses', () => {
        // The command is refused with this code, and changes nothing.
        const expectNothingChanged = (runtime, send, code) => {
            const before = { table: tableOf(runtime), seats: everySeat(runtime) };
            expectRefused(send(), code);
            expectSameTable(runtime, before);
        };

        it('asking out of turn, with nothing played, and a second time', () => {
            const nothingPlayed = startMatch();
            expectNothingChanged(nothingPlayed, () => askUndo(nothingPlayed, 1), PlaySkipErrors.NOTHING_TO_UNDO);

            const { runtime } = startWithTwoPlays();
            expectNothingChanged(runtime, () => askUndo(runtime, 2), PlaySkipErrors.NOT_YOUR_TURN);

            expectOk(askUndo(runtime, 1));
            expectNothingChanged(runtime, () => askUndo(runtime, 1), PlaySkipErrors.UNDO_ALREADY_ASKED);
        });

        it('answering when nothing is open, your own request, twice, or from outside the match', () => {
            const { runtime, two } = startWithTwoPlays({ players: [1, 2, 3] });
            expectNothingChanged(runtime, () => answerUndo(runtime, 2, true, two), PlaySkipErrors.REQUEST_NOT_OPEN);

            expectOk(askUndo(runtime, 1));
            expectNothingChanged(runtime, () => answerUndo(runtime, 1, true), PlaySkipErrors.NOT_YOUR_RESPONSE);
            expectNothingChanged(runtime, () => answerUndo(runtime, 9, true), PlaySkipErrors.NOT_YOUR_RESPONSE);

            expectOk(answerUndo(runtime, 2, true));
            for (const approve of [true, false]) {
                expectNothingChanged(runtime, () => answerUndo(runtime, 2, approve), PlaySkipErrors.NOT_YOUR_RESPONSE);
            }
        });

        it('any answer but true and false, and one that doesn\'t say which card', () => {
            const { runtime, two } = startWithTwoPlays();
            expectOk(askUndo(runtime, 1));

            for (const approve of ['true', 'false', '', 1, 0, null, undefined, {}, [true]]) {
                expectNothingChanged(runtime, () => answerUndo(runtime, 2, approve), PlaySkipErrors.BAD_COMMAND);
            }
            for (const cardId of [null, String(two), -1, {}]) {
                expectNothingChanged(runtime, () => answerUndo(runtime, 2, true, cardId), PlaySkipErrors.REQUEST_NOT_OPEN);
            }
        });
    });

    describe('what each player is offered and told', () => {
        it('offers askUndo only when it would work, and both answers to each player still to answer', () => {
            const { runtime, two } = startWithTwoPlays({ players: [1, 2, 3] });
            assert.deepEqual(runtime.legalMoves(1).at(-1), {
                command: { type: 'askUndo', playerId: 1 },
                label: 'Undo',
                targets: [],
            });
            assert.deepEqual(runtime.legalActions(2), []);

            expectOk(askUndo(runtime, 1));
            assert.deepEqual(runtime.legalActions(1), ['playCard', 'discard'], 'the turn goes on');
            for (const playerId of [2, 3]) {
                const answer = { type: 'answerUndo', playerId, cardId: two };
                assert.deepEqual(runtime.legalMoves(playerId), [
                    { command: { ...answer, approve: true }, label: 'Approve', targets: [] },
                    { command: { ...answer, approve: false }, label: 'Decline', targets: [] },
                ]);
            }

            expectOk(answerUndo(runtime, 2, true));
            assert.deepEqual(runtime.legalMoves(2), []);
            assert.deepEqual(runtime.legalActions(3), ['answerUndo']);
        });

        it('names a card that has gone into the deck since, and shows nothing else there', () => {
            const runtime = startMatch();
            buildPileForTests(runtime, 1, 11);
            const [twelve] = setHandForTests(runtime, 1, ['NUMBER_12', 'NUMBER_8']);
            expectOk(playCard(runtime, 1, twelve, 1));
            const shownBefore = shownCardIds(runtime.view(2));

            expectOk(askUndo(runtime, 1));

            assert.deepEqual(runtime.view(2).undoRequest.card, { id: twelve, key: 'NUMBER_12' });
            assert.sameMembers(shownCardIds(runtime.view(2)), [...shownBefore, twelve]);
        });

        it('shows everyone the pile coming back and then the card going home, and no pile clearing', () => {
            const runtime = startMatch();
            buildPileForTests(runtime, 1, 11);
            const pile = runtime.getStateForTests().zones.cardsIn('build:1');
            const [twelve] = setHandForTests(runtime, 1, ['NUMBER_12', 'NUMBER_8']);
            expectOk(playCard(runtime, 1, twelve, 1));

            const { events } = takeBack(runtime);

            for (const viewerId of [1, 2]) {
                assert.deepEqual(playSkip.redactEvents(events, viewerId), [
                    { type: 'undoAnswered', playerId: 2, approve: true },
                    ...pile.map(cardId => ({ type: CoreEvent.CARD_MOVED, cardId, from: 'deck', to: 'build:1' })),
                    { type: CoreEvent.CARD_MOVED, cardId: twelve, from: 'build:1', to: 'hand:1' },
                    { type: 'playUndone', playerId: 1, cardId: twelve, buildPile: 1 },
                ]);
            }
        });
    });

    describe('whole matches', () => {
        const pickOne = (rng, items) => {
            return items[rng.randIntBetween(0, items.length - 1)];
        };

        // Any move of the player on turn, chosen by its type first. While a request is open the others
        // mostly answer before the player goes on, and mostly approve, so that plays do go back.
        const pickMove = (runtime, rng) => {
            const { turn } = runtime.getStateForTests();
            const isAnswering = turn.undoRequest !== null && rng.randIntBetween(1, 5) > 1;
            if (isAnswering) {
                const { waitingFor } = runtime.view(turn.playerId).undoRequest;
                const [approval, refusal] = runtime.legalMoves(pickOne(rng, waitingFor));
                return rng.randIntBetween(1, 10) > 1 ? approval : refusal;
            }
            const moves = runtime.legalMoves(turn.playerId);
            const type = pickOne(rng, runtime.legalActions(turn.playerId));
            return pickOne(rng, moves.filter(move => move.command.type === type));
        };

        // The cards the view may show: the viewer's hand, every pile that lies face up, the stock tops,
        // and the card being asked about, which was played face up.
        const cardsInSight = (runtime, { viewerId, undoRequest }) => {
            const { zones } = runtime.getStateForTests();
            const cardIds = zones.cardsIn(`hand:${viewerId}`);
            for (const zoneId of zones.zoneIds()) {
                const [kind] = zoneId.split(':');
                if (kind === 'build' || kind === 'discard') {
                    cardIds.push(...zones.cardsIn(zoneId));
                }
                if (kind === 'stock') {
                    cardIds.push(...zones.cardsIn(zoneId).slice(-1));
                }
            }
            if (undoRequest !== null) {
                cardIds.push(undoRequest.card.id);
            }
            return cardIds;
        };

        // Plays random moves and checks after each one that every move offered would be accepted, that
        // no view shows a hidden card, and that a play taken back leaves the table as it was before it.
        // Returns { runtime, undone }, undone being how many plays went back.
        const playRandomMatch = (match, maxCommands) => {
            const runtime = GameRuntime.create(playSkip, match);
            const rng = new RandomNumberGen(`${match.seed}:moves`);
            let undone = 0;
            let tablesBefore = []; // before each play that can still go back, oldest first

            for (let commands = 0; commands < maxCommands && runtime.outcome() === null; commands += 1) {
                const table = tableOf(runtime);
                const { events } = expectOk(runtime.dispatch(pickMove(runtime, rng).command));

                const undoableCount = runtime.getStateForTests().turn.undoablePlays.length;
                if (events.some(event => event.type === 'playUndone')) {
                    assert.deepEqual(tableOf(runtime), tablesBefore.pop());
                    undone += 1;
                } else if (undoableCount > tablesBefore.length) {
                    tablesBefore.push(table);
                } else if (undoableCount === 0) {
                    tablesBefore = [];
                }

                assert.deepEqual(findBadMoves(runtime, match.players), []);
                for (const playerId of match.players) {
                    const view = runtime.view(playerId);
                    assert.sameMembers(shownCardIds(view), cardsInSight(runtime, view));
                }
            }
            return { runtime, undone };
        };

        const mixedDeck = { ...ORDINARY_DECK, ...SPECIAL_CARDS };
        // Runs out, so that hands stay empty.
        const smallDeck = {};
        for (const key of Object.keys(mixedDeck)) {
            smallDeck[key] = 2;
        }

        const MATCHES = [
            [2, { stockSize: 6, deck: mixedDeck }],
            [3, { stockSize: 6, handSize: 1, discardPiles: 6, deck: mixedDeck }],
            [3, { stockSize: 8, handSize: 3, discardPiles: 1, deck: smallDeck }],
            [6, { stockSize: 10, handSize: 10, discardPiles: 2, deck: mixedDeck }],
        ];

        for (const [playerCount, options] of MATCHES) {
            const { handSize = 5, discardPiles = 4, deck } = options;
            const cards = Object.values(deck).reduce((sum, count) => sum + count, 0);

            it(`${playerCount} players, ${cards} cards, ${handSize} in hand, ${discardPiles} to discard on: `
                + 'random plays go back exactly, no view leaks, and the save replays the same', () => {
                let undoneInAll = 0;
                for (const seed of ['a', 'b', 'c']) {
                    const match = { players: seatPlayers(playerCount), seed, options: { stepCards: true, ...options } };
                    const { runtime, undone } = playRandomMatch(match, 150);
                    undoneInAll += undone;

                    const loaded = GameRuntime.load(playSkip, JSON.parse(JSON.stringify(runtime.save())));
                    assert.deepEqual(everySeat(loaded), everySeat(runtime));
                    assert.deepEqual(loaded.outcome(), runtime.outcome());
                }
                assert.isAtLeast(undoneInAll, 5, 'the matches take plays back');
            });
        }
    });
});
