const { assert } = require('chai');
const { Errors } = require('../../src/protocol/errors');
const { Stage } = require('../../src/protocol/stages');
const { error } = require('../../src/rules/result');
const { Phase } = require('../../src/rules/phases');
const {
    runGuards,
    isInLobby,
    isPlaying,
    isTurnOwner,
    isPhase,
    hasActionsLeft,
    cardIsIn,
    cardHasTag,
    hasCardIdList,
    cardsAreIn,
} = require('../../src/rules/guards');
const { buildTestGame } = require('../helpers/buildTestGame');

// Player 1's turn, drawn, holding a cash card and a property.
const buildState = () => {
    const game = buildTestGame({
        hands: { 1: ['CASH_1', 'PROPERTY_BLUE_1'], 2: ['CASH_2'] },
        drawn: true,
    });
    const state = game.getStateForTests();
    return {
        state,
        cash: game.findCardForTests('hand:1', 'CASH_1'),
        property: game.findCardForTests('hand:1', 'PROPERTY_BLUE_1'),
        otherPlayersCash: game.findCardForTests('hand:2', 'CASH_2'),
    };
};

const codeOf = (problem) => {
    if (problem === null) {
        return null;
    }
    return problem.code;
};

describe('guards', () => {
    describe('runGuards', () => {
        it('returns null when every guard passes', () => {
            const passes = () => null;

            assert.isNull(runGuards([passes, passes], {}, {}));
        });

        it('stops at the first error, so later guards never run', () => {
            const ran = [];
            const passes = () => {
                ran.push('passes');
                return null;
            };
            const refuses = () => {
                ran.push('refuses');
                return error(Errors.NOT_YOUR_TURN, 'no');
            };
            const neverRuns = () => {
                ran.push('neverRuns');
                return null;
            };

            const problem = runGuards([passes, refuses, neverRuns], {}, {});

            assert.equal(problem.code, Errors.NOT_YOUR_TURN);
            assert.deepEqual(ran, ['passes', 'refuses']);
        });
    });

    describe('game stage', () => {
        it('isInLobby refuses once the game has started', () => {
            const { state } = buildState();

            assert.equal(codeOf(isInLobby(state)), Errors.GAME_ALREADY_STARTED);
        });

        it('isPlaying passes only while playing', () => {
            const { state } = buildState();
            assert.isNull(isPlaying(state));

            state.status.stage = Stage.LOBBY;
            assert.equal(codeOf(isPlaying(state)), Errors.GAME_NOT_STARTED);
        });
    });

    describe('turn', () => {
        it('isTurnOwner refuses other players', () => {
            const { state } = buildState();

            assert.isNull(isTurnOwner(state, { playerId: 1 }));
            assert.equal(codeOf(isTurnOwner(state, { playerId: 2 })), Errors.NOT_YOUR_TURN);
        });

        it('isPhase refuses other phases and names both', () => {
            const { state } = buildState();

            assert.isNull(isPhase(Phase.ACTION)(state, {}));
            const problem = isPhase(Phase.DRAW)(state, {});
            assert.equal(problem.code, Errors.WRONG_PHASE);
            assert.include(problem.message, 'draw');
            assert.include(problem.message, 'action');
        });

        it('hasActionsLeft refuses once every action is used', () => {
            const { state } = buildState();
            state.turn.actionsUsed = 2;
            assert.isNull(hasActionsLeft(state));

            state.turn.actionsUsed = 3;
            assert.equal(codeOf(hasActionsLeft(state)), Errors.NO_ACTIONS_LEFT);
        });
    });

    describe('cards', () => {
        it("cardIsIn checks the sending player's own zone", () => {
            const { state, cash, otherPlayersCash } = buildState();
            const inHand = cardIsIn('hand');

            assert.isNull(inHand(state, { playerId: 1, cardId: cash }));
            assert.equal(codeOf(inHand(state, { playerId: 1, cardId: otherPlayersCash })), Errors.CARD_NOT_THERE);
            assert.equal(codeOf(cardIsIn('bank')(state, { playerId: 1, cardId: cash })), Errors.CARD_NOT_THERE);
        });

        it('cardIsIn treats unknown and malformed ids as not there', () => {
            const { state, cash } = buildState();
            const inHand = cardIsIn('hand');

            assert.equal(codeOf(inHand(state, { playerId: 1, cardId: 999 })), Errors.CARD_NOT_THERE);
            assert.equal(codeOf(inHand(state, { playerId: 1, cardId: String(cash) })), Errors.CARD_NOT_THERE);
            assert.equal(codeOf(inHand(state, { playerId: 1 })), Errors.CARD_NOT_THERE);
        });

        it('cardHasTag refuses cards without the tag', () => {
            const { state, cash, property } = buildState();
            const bankable = cardHasTag('bankable');

            assert.isNull(bankable(state, { cardId: cash }));
            assert.equal(codeOf(bankable(state, { cardId: property })), Errors.CARD_CANT_DO_THAT);
        });

        it('hasCardIdList needs a non-empty list without repeats', () => {
            const { state, cash, property } = buildState();

            assert.isNull(hasCardIdList(state, { cardIds: [cash, property] }));
            assert.equal(codeOf(hasCardIdList(state, {})), Errors.BAD_COMMAND);
            assert.equal(codeOf(hasCardIdList(state, { cardIds: [] })), Errors.BAD_COMMAND);
            assert.equal(codeOf(hasCardIdList(state, { cardIds: cash })), Errors.BAD_COMMAND);
            assert.equal(codeOf(hasCardIdList(state, { cardIds: [cash, cash] })), Errors.BAD_COMMAND);
        });

        it('cardsAreIn refuses when any one card is elsewhere', () => {
            const { state, cash, property, otherPlayersCash } = buildState();
            const inHand = cardsAreIn('hand');

            assert.isNull(inHand(state, { playerId: 1, cardIds: [cash, property] }));
            const problem = inHand(state, { playerId: 1, cardIds: [cash, otherPlayersCash] });
            assert.equal(problem.code, Errors.CARD_NOT_THERE);
            assert.include(problem.message, String(otherPlayersCash));
        });
    });
});
