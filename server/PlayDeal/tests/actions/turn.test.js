const { assert } = require('chai');
const { Command } = require('../../src/protocol/commands');
const { Errors } = require('../../src/protocol/errors');
const { Event } = require('../../src/protocol/events');
const EventLog = require('../../src/rules/EventLog');
const { Phase, currentPhase } = require('../../src/rules/phases');
const { buildTestGame } = require('../helpers/buildTestGame');
const { expectOk, expectError, eventsOfType } = require('../helpers/expectResult');
const { cardsIn, keysIn, turnOf } = require('../helpers/readState');

const phaseOf = (game) => {
    return currentPhase(game.getStateForTests());
};

const repeat = (key, count) => {
    return new Array(count).fill(key);
};

// The table of the legacy "Turn and Phase" tests: two players holding 5 cards each, with plenty
// left in the deck. Hands hold CASH_1s and the deck CASH_2s, so draws are easy to spot.
const buildDealtGame = () => {
    return buildTestGame({
        deck: { CASH_2: 10 },
        hands: { 1: repeat('CASH_1', 5), 2: repeat('CASH_1', 5) },
    });
};

const draw = (game, playerId) => {
    return expectOk(game.dispatch({ type: Command.DRAW_CARDS, playerId }));
};

const endTurn = (game, playerId) => {
    return expectOk(game.dispatch({ type: Command.END_TURN, playerId }));
};

const drawAndEndTurn = (game, playerId) => {
    draw(game, playerId);
    return endTurn(game, playerId);
};

describe('drawCards', () => {
    // Ported from the legacy "Deal turn starting cards".
    it('draws 2 from the top of the deck and moves to the action phase', () => {
        const game = buildDealtGame();
        const deckBefore = cardsIn(game, 'deck');
        const topTwo = deckBefore.slice(-2).reverse();

        const result = draw(game, 1);

        assert.deepEqual(cardsIn(game, 'hand:1').slice(-2), topTwo);
        assert.lengthOf(cardsIn(game, 'hand:1'), 7);
        assert.deepEqual(cardsIn(game, 'deck'), deckBefore.slice(0, -2));
        assert.lengthOf(eventsOfType(result, Event.CARD_MOVED), 2);
        assert.equal(phaseOf(game), Phase.ACTION);
        assert.equal(turnOf(game).actionsUsed, 0);
    });

    it('cannot draw twice in a turn', () => {
        const game = buildDealtGame();
        draw(game, 1);

        expectError(game.dispatch({ type: Command.DRAW_CARDS, playerId: 1 }), Errors.WRONG_PHASE);
        assert.lengthOf(cardsIn(game, 'hand:1'), 7);
    });

    it("cannot draw on someone else's turn", () => {
        const game = buildDealtGame();

        expectError(game.dispatch({ type: Command.DRAW_CARDS, playerId: 2 }), Errors.NOT_YOUR_TURN);
    });

    it('draws 5 when the hand is empty', () => {
        const game = buildTestGame({ deck: { CASH_1: 6 } });

        draw(game, 1);

        assert.lengthOf(cardsIn(game, 'hand:1'), 5);
        assert.lengthOf(cardsIn(game, 'deck'), 1);
    });

    it('refills the deck from the active and discard piles when it runs out', () => {
        const game = buildTestGame({
            deck: { CASH_1: 1 },
            hands: { 1: ['CASH_2'] },
            banks: { 2: ['CASH_3', 'CASH_4'] },
        });
        const state = game.getStateForTests();
        const setupEvents = new EventLog();
        state.zones.move(game.findCardForTests('bank:2', 'CASH_3'), 'active', setupEvents);
        state.zones.move(game.findCardForTests('bank:2', 'CASH_4'), 'discard', setupEvents);

        draw(game, 1);

        // Unshuffled test deck: the refill puts active then discard back, so CASH_4 is on top.
        assert.deepEqual(keysIn(game, 'hand:1'), ['CASH_2', 'CASH_1', 'CASH_4']);
        assert.deepEqual(keysIn(game, 'deck'), ['CASH_3']);
        assert.deepEqual(cardsIn(game, 'active'), []);
        assert.deepEqual(cardsIn(game, 'discard'), []);
    });

    it('draws what it can when the deck and piles are all empty', () => {
        const game = buildTestGame({ hands: { 1: ['CASH_2'] } });

        draw(game, 1);

        assert.deepEqual(keysIn(game, 'hand:1'), ['CASH_2']);
        assert.equal(phaseOf(game), Phase.ACTION);
    });
});

describe('endTurn', () => {
    // Ported from the legacy "Attempt to pass turn when in draw phase should fail".
    it('is refused before drawing', () => {
        const game = buildDealtGame();

        expectError(game.dispatch({ type: Command.END_TURN, playerId: 1 }), Errors.WRONG_PHASE);
        assert.equal(turnOf(game).playerId, 1);
    });

    it("is refused on someone else's turn", () => {
        const game = buildDealtGame();
        draw(game, 1);

        expectError(game.dispatch({ type: Command.END_TURN, playerId: 2 }), Errors.NOT_YOUR_TURN);
    });

    // Ported from the legacy "Attempt to pass turn when in done phase should pass turn to player 2".
    it('passes the turn to the next player, who starts in the draw phase', () => {
        const game = buildDealtGame();

        drawAndEndTurn(game, 1);

        assert.deepEqual(turnOf(game), { playerId: 2, hasDrawn: false, actionsUsed: 0, wantsToEnd: false });
        assert.equal(phaseOf(game), Phase.DRAW);
    });

    it('wraps round to the first player after the last', () => {
        const game = buildDealtGame();

        drawAndEndTurn(game, 1);
        drawAndEndTurn(game, 2);

        assert.equal(turnOf(game).playerId, 1);
    });

    // Ported from the legacy "pass turn with 9 cards in hand should end in discard phase".
    it('moves to the discard phase when the hand is over the limit', () => {
        const game = buildDealtGame();
        drawAndEndTurn(game, 1);
        drawAndEndTurn(game, 2);
        draw(game, 1);

        const result = endTurn(game, 1);

        assert.lengthOf(cardsIn(game, 'hand:1'), 9);
        assert.equal(phaseOf(game), Phase.DISCARD);
        assert.equal(turnOf(game).playerId, 1);
        assert.deepEqual(result.events, [{ type: Event.PHASE_CHANGED, playerId: 1, phase: Phase.DISCARD }]);
    });
});

describe('discard', () => {
    // Player 1 holding 9 cards, in the discard phase.
    const buildDiscardGame = () => {
        const game = buildDealtGame();
        drawAndEndTurn(game, 1);
        drawAndEndTurn(game, 2);
        drawAndEndTurn(game, 1);
        return game;
    };

    // Ported from the legacy "pass turn with 9 cards ... discard" test.
    it('discarding down to the limit ends the turn', () => {
        const game = buildDiscardGame();
        const [first, second] = cardsIn(game, 'hand:1');

        const result = expectOk(game.dispatch({ type: Command.DISCARD, playerId: 1, cardIds: [first, second] }));

        assert.deepEqual(cardsIn(game, 'discard'), [first, second]);
        assert.lengthOf(cardsIn(game, 'hand:1'), 7);
        assert.equal(turnOf(game).playerId, 2);
        assert.lengthOf(eventsOfType(result, Event.TURN_STARTED), 1);
    });

    it('discarding fewer keeps the discard phase', () => {
        const game = buildDiscardGame();
        const [first, second] = cardsIn(game, 'hand:1');

        expectOk(game.dispatch({ type: Command.DISCARD, playerId: 1, cardIds: [first] }));
        assert.equal(phaseOf(game), Phase.DISCARD);

        expectOk(game.dispatch({ type: Command.DISCARD, playerId: 1, cardIds: [second] }));
        assert.equal(turnOf(game).playerId, 2);
    });

    it('refuses to discard below the limit', () => {
        const game = buildDiscardGame();
        const threeCards = cardsIn(game, 'hand:1').slice(0, 3);

        expectError(game.dispatch({ type: Command.DISCARD, playerId: 1, cardIds: threeCards }), Errors.BAD_COMMAND);
        assert.lengthOf(cardsIn(game, 'hand:1'), 9);
    });

    it('refuses cards that are not in the hand, or a bad list', () => {
        const game = buildDiscardGame();
        const [first] = cardsIn(game, 'hand:1');
        const otherPlayersCard = cardsIn(game, 'hand:2')[0];

        expectError(game.dispatch({ type: Command.DISCARD, playerId: 1, cardIds: [first, otherPlayersCard] }),
            Errors.CARD_NOT_THERE);
        expectError(game.dispatch({ type: Command.DISCARD, playerId: 1, cardIds: [] }), Errors.BAD_COMMAND);
        expectError(game.dispatch({ type: Command.DISCARD, playerId: 1, cardIds: [first, first] }), Errors.BAD_COMMAND);
        assert.lengthOf(cardsIn(game, 'hand:1'), 9);
    });

    it('is refused outside the discard phase', () => {
        const game = buildDealtGame();
        draw(game, 1);
        const [first] = cardsIn(game, 'hand:1');

        expectError(game.dispatch({ type: Command.DISCARD, playerId: 1, cardIds: [first] }), Errors.WRONG_PHASE);
    });
});
