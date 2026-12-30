import { assert } from 'chai';
import { CoreEvent, GameRuntime, RandomNumberGen } from '@play/core';
import { findBadMoves } from '@play/core/testing';
import { playSkip, PlaySkipErrors } from '../src/index.js';
import { lastPlay } from '../src/undo.js';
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

// Taking back plays and discards (src/undo.js).

const { PLUS_2, MINUS_1, ...ORDINARY_DECK } = playSkip.defaultOptions.deck;
const SPECIAL_CARDS = { PLUS_2: 8, PLUS_12: 4, MINUS_1: 8, MINUS_12: 4, TIMES_2: 8, DIVIDE_2: 8, PLUS_OR_MINUS_2: 8, TIMES_OR_DIVIDE_2: 8 };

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

// What a play or a discard changes: the cards in every zone, in order, with what each counts as, whose
// turn it is and how the match goes on. The deck's cards are in id order: a play that clears a pile
// shuffles them, and taking it back leaves them as they are.
const tableOf = (runtime) => {
    const { cards, zones, turn, turnsWithoutProgress } = runtime.getStateForTests();
    const table = { playerId: turn.playerId, madeProgress: turn.madeProgress, turnsWithoutProgress };
    for (const zoneId of zones.zoneIds()) {
        table[zoneId] = zones.cardsIn(zoneId).map(cardId => ({ cardId, playedAs: cards.get(cardId).state.playedAs }));
    }
    table.deck.sort((first, second) => first.cardId - second.cardId);
    return table;
};

const deckOf = (runtime) => {
    return runtime.getStateForTests().zones.cardsIn('deck');
};

const everySeat = (runtime) => {
    const { players } = runtime.getStateForTests();
    return players.map(playerId => ({ view: runtime.view(playerId), moves: runtime.legalMoves(playerId) }));
};

const expectSameTable = (runtime, expected) => {
    assert.deepEqual({ table: tableOf(runtime), seats: everySeat(runtime) }, expected);
};

// --- Asking and answering ---------------------------------------------

// Whoever made the last play or discard that can go back asks, and everyone else approves. Returns the
// last approval's result.
const takeBack = (runtime) => {
    const state = runtime.getStateForTests();
    const { playerId: askerId } = lastPlay(state);
    let result = expectOk(askUndo(runtime, askerId));
    for (const playerId of state.players.filter(other => other !== askerId)) {
        result = expectOk(answerUndo(runtime, playerId, true));
    }
    return result;
};

// Plays the card (a ± or ×÷ as `operation`) and takes it back, and checks that nothing is left of it, for
// anyone.
const expectNoTraceAfterUndo = (runtime, cardId, buildPile, operation) => {
    const before = { table: tableOf(runtime), seats: everySeat(runtime) };
    expectOk(playCard(runtime, 1, cardId, buildPile, operation));
    assert.notDeepEqual(tableOf(runtime), before.table);

    takeBack(runtime);

    expectSameTable(runtime, before);
};

// Discards the card and takes it back, and checks that nothing is left of it, for anyone.
const expectNoTraceAfterDiscardUndo = (runtime, playerId, cardId, discardPile) => {
    const before = { table: tableOf(runtime), seats: everySeat(runtime) };
    const deckBefore = deckOf(runtime);
    expectOk(discard(runtime, playerId, cardId, discardPile));
    assert.notEqual(runtime.view(playerId).turn.playerId, playerId);

    takeBack(runtime);

    expectSameTable(runtime, before);
    assert.deepEqual(deckOf(runtime), deckBefore);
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
            ['a ×÷2 as ×2 landing on 12', AT_6, 'TIMES_OR_DIVIDE_2', 'TIMES'],
            ['a ×÷2 as ÷2 emptying a pile', AT_1, 'TIMES_OR_DIVIDE_2', 'DIVIDE'],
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
        it('leaves only the discard to ask about, for the player who made it', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            const [one, eight] = setHandForTests(runtime, 1, ['NUMBER_1', 'NUMBER_8', 'NUMBER_9']);
            expectOk(playCard(runtime, 1, one, 1));
            expectOk(discard(runtime, 1, eight, 1));

            expectRefused(askUndo(runtime, 2), PlaySkipErrors.NOTHING_TO_UNDO);
            expectRefused(askUndo(runtime, 3), PlaySkipErrors.NOT_YOUR_TURN);
            expectOk(askUndo(runtime, 1));
            assert.equal(runtime.view(1).undoRequest.card.id, eight);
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
                assert.notInclude(runtime.legalActions(2), 'answerUndo');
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

    describe('a discard', () => {
        const undoneEvent = (cardId) => ({ type: 'playUndone', playerId: 1, cardId, discardPile: 2 });

        // Player 1 has discarded an 8 from between a 3 and a 9 onto their second pile.
        const startWithDiscard = (overrides) => {
            const runtime = startMatch(overrides);
            const [, eight] = setHandForTests(runtime, 1, ['NUMBER_3', 'NUMBER_8', 'NUMBER_9']);
            const before = { table: tableOf(runtime), seats: everySeat(runtime) };
            expectOk(discard(runtime, 1, eight, 2));
            return { runtime, eight, before };
        };

        for (const playerCount of [2, 3, 6]) {
            it(`goes back once everyone else at a table of ${playerCount} approves, also the player on turn`, () => {
                const { runtime, eight, before } = startWithDiscard({ players: seatPlayers(playerCount) });
                const waitingFor = seatPlayers(playerCount).slice(1);

                const asked = expectOk(askUndo(runtime, 1));

                assert.deepEqual(asked.events, [{ type: 'undoAsked', playerId: 1, cardId: eight, discardPile: 2 }]);
                assert.deepEqual(runtime.view(2).undoRequest, {
                    playerId: 1,
                    card: { id: eight, key: 'NUMBER_8' },
                    discardPile: 2,
                    approvedBy: [],
                    waitingFor,
                });
                assert.deepEqual(runtime.view(2).turn, { playerId: 2, phase: 'play' });
                for (const playerId of waitingFor) {
                    expectOk(answerUndo(runtime, playerId, true));
                }
                expectSameTable(runtime, before);
            });
        }

        it('leaves no trace, with any hand size and number of discard piles, and can go elsewhere then', () => {
            for (const options of TABLE_SIZES) {
                const runtime = startMatch({ options, players: [1, 2, 3] });
                const [, card] = setHandForTests(runtime, 1, ['NUMBER_3', 'PLUS_2', 'NUMBER_9']);
                expectNoTraceAfterDiscardUndo(runtime, 1, card, 1);
                expectNoTraceAfterDiscardUndo(runtime, 1, card, options.discardPiles);
            }
        });

        it('gives the turn back, and the next player draws the same cards after the next discard', () => {
            const { runtime, eight } = startWithDiscard();
            const drawn = runtime.getStateForTests().zones.cardsIn('hand:2');

            const { events } = takeBack(runtime);

            assert.deepInclude(events, undoneEvent(eight));
            assert.deepInclude(events, { type: CoreEvent.PHASE_CHANGED, playerId: 1, phase: 'play' });
            assert.deepEqual(runtime.view(2).zones['hand:2'], { count: 0, cards: [] });
            expectOk(discard(runtime, 1, eight, 1));
            assert.deepEqual(runtime.getStateForTests().zones.cardsIn('hand:2'), drawn);
        });

        it('leaves the cards the next player already had, and gives back only the ones drawn', () => {
            const runtime = startMatch();
            const [eight] = setHandForTests(runtime, 1, ['NUMBER_8', 'NUMBER_9']);
            const held = setHandForTests(runtime, 2, ['NUMBER_4', 'NUMBER_5', 'NUMBER_6']);

            expectNoTraceAfterDiscardUndo(runtime, 1, eight, 1);

            assert.deepEqual(runtime.getStateForTests().zones.cardsIn('hand:2'), held);
        });

        for (const deckSize of [0, 1]) {
            it(`goes back when the deck had ${deckSize} cards left for the next player`, () => {
                const runtime = startMatch();
                const [eight] = setHandForTests(runtime, 1, ['NUMBER_8', 'NUMBER_9']);
                setHandForTests(runtime, 2, ['NUMBER_4', 'NUMBER_5']);
                emptyZoneForTests(runtime, 'deck', 'discard:2:1');
                for (let count = 0; count < deckSize; count += 1) {
                    moveCardForTests(runtime, 'NUMBER_7', 'discard:2:1', 'deck');
                }

                expectNoTraceAfterDiscardUndo(runtime, 1, eight, 1);
            });
        }

        it('goes back before the plays of that turn, which can then go back too', () => {
            const { runtime, eight } = startWithTwoPlays({ players: [1, 2, 3] });

            expectNoTraceAfterDiscardUndo(runtime, 1, eight, 1);

            takeBack(runtime);
            takeBack(runtime);
            assert.equal(runtime.view(1).buildPiles[0].value, 0);
            expectRefused(askUndo(runtime, 1), PlaySkipErrors.NOTHING_TO_UNDO);
        });

        it('stands for good after one "no", with the plays before it', () => {
            const { runtime, eight } = startWithTwoPlays({ players: [1, 2, 3] });
            expectOk(discard(runtime, 1, eight, 1));
            const table = tableOf(runtime);
            expectOk(askUndo(runtime, 1));
            expectOk(answerUndo(runtime, 3, true));

            expectOk(answerUndo(runtime, 2, false));

            assert.deepEqual(tableOf(runtime), table);
            assert.isNull(runtime.view(1).undoRequest);
            assert.deepEqual(runtime.legalMoves(1), []);
            expectRefused(askUndo(runtime, 1), PlaySkipErrors.NOT_YOUR_TURN);
        });

        describe('stands once the next player makes a move, which drops the request', () => {
            const MOVES = [
                ['playing a card', (runtime) => {
                    const [one] = setHandForTests(runtime, 2, ['NUMBER_1', 'NUMBER_5']);
                    return playCard(runtime, 2, one, 1);
                }],
                ['discarding', (runtime) => {
                    const [five] = setHandForTests(runtime, 2, ['NUMBER_5', 'NUMBER_6']);
                    return discard(runtime, 2, five, 1);
                }],
                ['playing a Swap', (runtime) => {
                    const [swap] = setHandForTests(runtime, 2, ['SWAP', 'NUMBER_5']);
                    const played = expectOk(runtime.dispatch({ type: 'playSwap', playerId: 2, cardId: swap }));
                    expectOk(runtime.dispatch({ type: 'finishSwap', playerId: 2, swapCardId: swap, cardIds: [] }));
                    return played;
                }],
                ['ending the turn', (runtime) => {
                    emptyZoneForTests(runtime, 'hand:2', 'discard:2:1');
                    return endTurn(runtime, 2);
                }],
            ];
            for (const [what, move] of MOVES) {
                it(`by ${what}`, () => {
                    for (const isAsking of [true, false]) {
                        const { runtime, eight } = startWithDiscard({ players: [1, 2, 3], options: { deck: { ...ORDINARY_DECK, SWAP: 4 } } });
                        if (isAsking) {
                            expectOk(askUndo(runtime, 1));
                        }

                        const { events } = expectOk(move(runtime));

                        const dropped = events.filter(event => event.type === 'undoDropped');
                        assert.deepEqual(dropped, isAsking ? [{ type: 'undoDropped', playerId: 2 }] : []);
                        assert.isNull(runtime.view(1).undoRequest);
                        assert.deepEqual(runtime.legalMoves(1), []);
                        expectRefused(askUndo(runtime, 1), PlaySkipErrors.NOT_YOUR_TURN);
                        expectRefused(answerUndo(runtime, 3, true, eight), PlaySkipErrors.REQUEST_NOT_OPEN);
                    }
                });
            }
        });

        it('can be asked about again once the next player has taken their own move back', () => {
            const { runtime, eight, before } = startWithDiscard({ players: [1, 2, 3] });
            const [one, five] = setHandForTests(runtime, 2, ['NUMBER_1', 'NUMBER_5', 'NUMBER_6']);
            // As if those were the cards drawn.
            runtime.getStateForTests().turn.cardsDrawn = 3;
            expectNoTraceAfterDiscardUndo(runtime, 2, five, 1);
            expectOk(playCard(runtime, 2, one, 1));
            takeBack(runtime);

            const { events } = takeBack(runtime);

            assert.deepInclude(events, undoneEvent(eight));
            assert.deepEqual(tableOf(runtime), before.table);
        });

        it('stays when it blocked the match, which is over', () => {
            const runtime = startMatch({ options: { handSize: 1 } });
            const [eight] = setHandForTests(runtime, 1, ['NUMBER_8']);
            setHandForTests(runtime, 2, ['NUMBER_8']);
            emptyZoneForTests(runtime, 'deck', 'discard:2:1');
            // As if nobody had drawn or built since the turn before.
            runtime.getStateForTests().turn.madeProgress = false;
            runtime.getStateForTests().turnsWithoutProgress = 1;

            const { events } = expectOk(discard(runtime, 1, eight, 1));

            assert.deepInclude(events, { type: 'gameBlocked' });
            assert.deepEqual(runtime.legalMoves(1), []);
            expectRefused(askUndo(runtime, 1), PlaySkipErrors.GAME_OVER);
        });

        it('offers the player on turn who is asked their own moves and both answers', () => {
            const { runtime } = startWithDiscard({ players: [1, 2, 3] });
            setHandForTests(runtime, 2, ['NUMBER_1', 'NUMBER_5']);
            assert.deepEqual(runtime.legalActions(1), ['askUndo']);

            expectOk(askUndo(runtime, 1));

            assert.deepEqual(runtime.legalMoves(1), []);
            assert.deepEqual(runtime.legalActions(2), ['playCard', 'discard', 'answerUndo']);
            assert.deepEqual(runtime.legalActions(3), ['answerUndo']);
            expectRefused(askUndo(runtime, 1), PlaySkipErrors.UNDO_ALREADY_ASKED);
            expectRefused(askUndo(runtime, 2), PlaySkipErrors.NOTHING_TO_UNDO);
        });

        it('tells nobody but the player who drew them which cards go back to the deck', () => {
            const { runtime, eight } = startWithDiscard({ players: [1, 2, 3] });
            const drawn = runtime.getStateForTests().zones.cardsIn('hand:2');
            assert.lengthOf(drawn, 5);

            const { events } = takeBack(runtime);

            for (const viewerId of [1, 2, 3]) {
                const cardIds = [...drawn].reverse().map(cardId => (viewerId === 2 ? cardId : null));
                assert.deepEqual(playSkip.redactEvents(events, viewerId), [
                    { type: 'undoAnswered', playerId: 3, approve: true },
                    ...cardIds.map(cardId => ({ type: CoreEvent.CARD_MOVED, cardId, from: 'hand:2', to: 'deck' })),
                    { type: CoreEvent.CARD_MOVED, cardId: eight, from: 'discard:1:2', to: 'hand:1' },
                    undoneEvent(eight),
                    { type: CoreEvent.PHASE_CHANGED, playerId: 1, phase: 'play' },
                ]);
                const shown = shownCardIds(runtime.view(viewerId));
                assert.isFalse(drawn.some(cardId => shown.includes(cardId)));
            }
        });
    });

    describe('a match saved before discards could be taken back', () => {
        // Recorded with the rules of that time: it has a play taken back and a request dropped by a discard.
        // It was version 2. Version 3 only changed what happens to a Swap, and this deck has none.
        const SAVED = {
            gameId: 'playskip',
            version: playSkip.version,
            options: {
                stockSize: 2,
                handSize: 5,
                discardPiles: 4,
                stepCards: true,
                deck: {
                    NUMBER_1: 12, NUMBER_2: 12, NUMBER_3: 12, NUMBER_4: 12, NUMBER_5: 12, NUMBER_6: 12,
                    NUMBER_7: 12, NUMBER_8: 12, NUMBER_9: 12, NUMBER_10: 12, NUMBER_11: 12, NUMBER_12: 12,
                    PLUS_1: 18, PLUS_2: 8, PLUS_12: 4, MINUS_1: 8, MINUS_12: 4, TIMES_2: 8, DIVIDE_2: 8, PLUS_OR_MINUS_2: 8,
                },
            },
            seed: 'old43',
            players: [1, 2],
            commands: [
                { type: 'playCard', playerId: 1, cardId: 180, buildPile: 1 },
                { type: 'discard', playerId: 1, cardId: 21, discardPile: 4 },
                { type: 'discard', playerId: 2, cardId: 193, discardPile: 4 },
                { type: 'discard', playerId: 1, cardId: 88, discardPile: 4 },
                { type: 'playCard', playerId: 2, cardId: 178, buildPile: 4 },
                { type: 'askUndo', playerId: 2 },
                { type: 'answerUndo', playerId: 1, cardId: 178, approve: true },
                { type: 'playCard', playerId: 2, cardId: 155, buildPile: 3 },
                { type: 'playCard', playerId: 2, cardId: 178, buildPile: 2 },
                { type: 'askUndo', playerId: 2 },
                { type: 'discard', playerId: 2, cardId: 97, discardPile: 4 },
                { type: 'discard', playerId: 1, cardId: 82, discardPile: 1 },
                { type: 'discard', playerId: 2, cardId: 74, discardPile: 2 },
                { type: 'discard', playerId: 1, cardId: 141, discardPile: 2 },
                { type: 'playCard', playerId: 2, cardId: 172, buildPile: 3 },
            ],
        };

        it('loads and ends as it did', () => {
            const runtime = GameRuntime.load(playSkip, SAVED);

            assert.deepEqual(runtime.outcome(), { winners: [2], scores: { 1: 2, 2: 0 } });
            const { zones } = runtime.getStateForTests();
            assert.deepEqual(zones.cardsIn('hand:1'), [56, 209, 65, 13]);
            assert.deepEqual(zones.cardsIn('build:3'), [155, 172]);
            assert.deepEqual(zones.cardsIn('discard:1:4'), [21, 88]);
            assert.deepEqual(zones.cardsIn('discard:2:4'), [193, 97]);
            assert.equal(zones.count('deck'), 188);
        });
    });

    describe('whole matches', () => {
        const pickOne = (rng, items) => {
            return items[rng.randIntBetween(0, items.length - 1)];
        };

        // Any move of the player on turn, chosen by its type first. While a request is open the others
        // mostly answer before the player goes on, and mostly approve, so that plays do go back. Now and
        // then the player who has just discarded asks for the card back.
        const pickMove = (runtime, rng) => {
            const { players, turn } = runtime.getStateForTests();
            const isAnswering = turn.undoRequest !== null && rng.randIntBetween(1, 5) > 1;
            if (isAnswering) {
                const { waitingFor } = runtime.view(turn.playerId).undoRequest;
                const [approval, refusal] = runtime.legalMoves(pickOne(rng, waitingFor)).filter(({ command }) => command.type === 'answerUndo');
                return rng.randIntBetween(1, 10) > 1 ? approval : refusal;
            }
            const discarder = players.find(playerId => playerId !== turn.playerId && runtime.legalActions(playerId).includes('askUndo'));
            if (discarder !== undefined && rng.randIntBetween(1, 3) === 1) {
                return runtime.legalMoves(discarder)[0];
            }
            const moves = runtime.legalMoves(turn.playerId);
            const type = pickOne(rng, runtime.legalActions(turn.playerId));
            return pickOne(rng, moves.filter(move => move.command.type === type));
        };

        // The cards the view may show: the viewer's hand, every pile that lies face up, the tops of the
        // stocks and the action pile, and the card being asked about, which was played face up.
        const cardsInSight = (runtime, { viewerId, undoRequest }) => {
            const { zones } = runtime.getStateForTests();
            const cardIds = zones.cardsIn(`hand:${viewerId}`);
            for (const zoneId of zones.zoneIds()) {
                const [kind] = zoneId.split(':');
                if (kind === 'build' || kind === 'discard') {
                    cardIds.push(...zones.cardsIn(zoneId));
                }
                if (kind === 'stock' || kind === 'action') {
                    cardIds.push(...zones.cardsIn(zoneId).slice(-1));
                }
            }
            if (undoRequest !== null) {
                cardIds.push(undoRequest.card.id);
            }
            return cardIds;
        };

        // Plays random moves and checks after each one that every move offered would be accepted, that
        // no view shows a hidden card, and that a play or discard taken back leaves everything as it was
        // before it. Returns { runtime, undone }, undone being how many of each went back.
        const playRandomMatch = (match, maxCommands) => {
            const runtime = GameRuntime.create(playSkip, match);
            const rng = new RandomNumberGen(`${match.seed}:moves`);
            const undone = { plays: 0, discards: 0 };
            // { table, seats, deck } before each play or discard that can still go back, oldest first. deck
            // is its order, or null once an undone play has left it shuffled. seats is null when it dropped a
            // request, because the request stays dropped.
            let before = [];
            let last = null;

            for (let commands = 0; commands < maxCommands && runtime.outcome() === null; commands += 1) {
                const isAsking = runtime.getStateForTests().turn.undoRequest !== null;
                const now = { table: tableOf(runtime), seats: isAsking ? null : everySeat(runtime), deck: deckOf(runtime) };
                const { events } = expectOk(runtime.dispatch(pickMove(runtime, rng).command));

                const previous = last;
                last = lastPlay(runtime.getStateForTests());
                const undo = events.find(event => event.type === 'playUndone');
                if (undo !== undefined) {
                    const { table, seats, deck } = before.pop();
                    assert.deepEqual(tableOf(runtime), table);
                    if (seats !== null) {
                        assert.deepEqual(everySeat(runtime), seats);
                    }
                    const isDiscard = undo.discardPile !== undefined;
                    undone[isDiscard ? 'discards' : 'plays'] += 1;
                    const hasSameDeck = deck !== null && deck.every((cardId, index) => cardId === deckOf(runtime)[index]);
                    if (isDiscard && deck !== null) {
                        assert.isTrue(hasSameDeck, 'the drawn cards are back in their old order');
                    }
                    if (!hasSameDeck) {
                        before = before.map(entry => ({ ...entry, deck: null }));
                    }
                } else if (last === null) {
                    before = [];
                } else if (last !== previous) {
                    before.push(now);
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
            [3, { stockSize: 6, deck: { ...mixedDeck, SWAP: 12 } }],
            [3, { stockSize: 6, handSize: 1, discardPiles: 6, deck: mixedDeck }],
            [3, { stockSize: 8, handSize: 3, discardPiles: 1, deck: smallDeck }],
            [6, { stockSize: 10, handSize: 10, discardPiles: 2, deck: mixedDeck }],
        ];

        for (const [playerCount, options] of MATCHES) {
            const { handSize = 5, discardPiles = 4, deck } = options;
            const cards = Object.values(deck).reduce((sum, count) => sum + count, 0);

            it(`${playerCount} players, ${cards} cards, ${handSize} in hand, ${discardPiles} to discard on: `
                + 'random plays and discards go back exactly, no view leaks, and the save replays the same', () => {
                const undoneInAll = { plays: 0, discards: 0 };
                for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
                    const match = { players: seatPlayers(playerCount), seed, options: { stepCards: true, ...options } };
                    const { runtime, undone } = playRandomMatch(match, 150);
                    undoneInAll.plays += undone.plays;
                    undoneInAll.discards += undone.discards;

                    const loaded = GameRuntime.load(playSkip, JSON.parse(JSON.stringify(runtime.save())));
                    assert.deepEqual(everySeat(loaded), everySeat(runtime));
                    assert.deepEqual(loaded.outcome(), runtime.outcome());
                }
                assert.isAtLeast(undoneInAll.plays, 5, 'the matches take plays back');
                assert.isAtLeast(undoneInAll.discards, 5, 'the matches take discards back');
            });
        }
    });
});
