import { assert } from 'chai';
import { GameRuntime } from '@play/core';
import { playDeal } from '../src/index.js';
import { Command } from '../src/protocol/commands.js';
import { Phase } from '../src/rules/phases.js';
import { legalActions } from '../src/rules/legalActions.js';
import { buildTestGame } from './helpers/buildTestGame.js';
import { expectOk } from './helpers/expectResult.js';
import { requestOpenedFor } from './helpers/requests.js';

// PlayDeal as a GameDefinition, driven by @play/core's GameRuntime the way the server will.

const startMatch = (overrides = {}) => {
    return GameRuntime.create(playDeal, { players: [1, 2], seed: 'match', ...overrides });
};

// Each player draws, ends their turn and discards down to the hand limit when they must.
const playSimpleTurns = (runtime, turnCount) => {
    for (let turn = 0; turn < turnCount; turn += 1) {
        const playerId = runtime.view(1).turn.playerId;
        expectOk(runtime.dispatch({ type: Command.DRAW_CARDS, playerId }));
        expectOk(runtime.dispatch({ type: Command.END_TURN, playerId }));

        const view = runtime.view(playerId);
        if (view.turn.phase === Phase.DISCARD) {
            const extra = view.hand.length - view.settings.maxHandSize;
            const cardIds = view.hand.slice(0, extra).map(card => card.id);
            expectOk(runtime.dispatch({ type: Command.DISCARD, playerId, cardIds }));
        }
    }
};

describe('playDeal (GameDefinition)', () => {
    describe('setup', () => {
        it('seats the players, deals five cards each and starts player 1\'s turn', () => {
            const runtime = startMatch({ players: [1, 2, 3] });
            const view = runtime.view(2);

            assert.lengthOf(view.hand, 5);
            assert.deepEqual(view.players.map(player => player.handCount), [5, 5, 5]);
            assert.deepEqual(view.turn, { playerId: 1, hasDrawn: false, actionsUsed: 0, wantsToEnd: false, phase: Phase.DRAW });
            assert.isNull(runtime.outcome());
        });

        it('takes options for the deck and the rule settings', () => {
            const runtime = startMatch({ options: { deck: 'cashOnly', setsToWin: 2 } });

            assert.equal(runtime.view(1).settings.setsToWin, 2);
            assert.equal(runtime.view(1).deckCount, 20 - 10);
        });

        it('refuses unknown decks, bad settings and player counts outside 2 to 5', () => {
            assert.throws(() => startMatch({ options: { deck: 'tarot' } }), /deck must be one of/);
            assert.throws(() => startMatch({ options: { actionsPerTurn: 0 } }), /actionsPerTurn/);
            assert.throws(() => startMatch({ options: { setsToWin: 1.5 } }), /setsToWin/);
            assert.throws(() => startMatch({ players: [1] }), /2 to 5 players/);
            assert.throws(() => startMatch({ players: [1, 2, 3, 4, 5, 6] }), /2 to 5 players/);
        });

        // A huge number would make the opening deal loop for hours, blocking the whole server.
        it('refuses every number setting outside its range', () => {
            const ranges = {
                startingHandSize: [1, 20],
                cardsDrawnPerTurn: [1, 10],
                cardsDrawnWithEmptyHand: [1, 10],
                actionsPerTurn: [1, 10],
                maxHandSize: [1, 30],
                setsToWin: [1, 10],
            };
            for (const [key, [min, max]] of Object.entries(ranges)) {
                assert.isNull(playDeal.validateOptions({ ...playDeal.defaultOptions, [key]: min }), `${key} ${min}`);
                assert.isNull(playDeal.validateOptions({ ...playDeal.defaultOptions, [key]: max }), `${key} ${max}`);
                for (const value of [min - 1, max + 1, 1e300, '5', null]) {
                    const problem = playDeal.validateOptions({ ...playDeal.defaultOptions, [key]: value });
                    assert.match(problem, new RegExp(`${key} must be a whole number from ${min} to ${max}`), `${key} ${value}`);
                }
            }
        });

        it('stops dealing when the cards run out', () => {
            const runtime = startMatch({ players: [1, 2, 3, 4, 5], options: { deck: 'cashOnly', startingHandSize: 20 } });
            const view = runtime.view(1);

            assert.equal(view.deckCount, 0);
            assert.deepEqual(view.players.map(player => player.handCount), [4, 4, 4, 4, 4]);
        });

        it('has no lobby commands: the players are seated by setup', () => {
            assert.equal(startMatch().dispatch({ type: Command.JOIN_GAME }).error.code, 'UNKNOWN_ACTION');
        });
    });

    describe('legalActions', () => {
        it('offers the turn owner the commands of their phase, and the others nothing', () => {
            const runtime = startMatch();

            assert.deepEqual(runtime.legalActions(1), [Command.DRAW_CARDS]);
            assert.deepEqual(runtime.legalActions(2), []);

            expectOk(runtime.dispatch({ type: Command.DRAW_CARDS, playerId: 1 }));

            assert.include(runtime.legalActions(1), Command.BANK_CARD);
            assert.include(runtime.legalActions(1), Command.END_TURN);
        });

        it('drops the commands that cost an action once all are used', () => {
            const game = buildTestGame({ drawn: true });
            const state = game.getStateForTests();
            state.turn.actionsUsed = state.settings.actionsPerTurn;

            assert.deepEqual(legalActions(state, 1), [Command.MOVE_PROPERTY, Command.FLIP_WILD, Command.END_TURN]);
        });

        it('offers whoever must answer a request their answers', () => {
            const game = buildTestGame({ hands: { 1: ['BLOCK_PARTY'], 2: ['NOPE'] }, drawn: true });
            const blockParty = game.findCardForTests('hand:1', 'BLOCK_PARTY');
            const played = expectOk(game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId: blockParty }));
            const requestId = requestOpenedFor(played, 2);
            const state = game.getStateForTests();

            assert.deepEqual(legalActions(state, 2), [Command.SAY_NO, Command.PAY]);
            assert.deepEqual(legalActions(state, 1), []);

            const nope = game.findCardForTests('hand:2', 'NOPE');
            expectOk(game.dispatch({ type: Command.SAY_NO, playerId: 2, requestId, cardId: nope }));

            assert.deepEqual(legalActions(state, 1), [Command.GIVE_IN]);
        });

        it('offers nothing once the game is over', () => {
            const game = buildTestGame({ drawn: true });
            game.getStateForTests().status.stage = 'finished';

            assert.deepEqual(legalActions(game.getStateForTests(), 1), []);
        });
    });

    describe('save and load through the runtime', () => {
        it('a match replays to the same views and save', () => {
            const runtime = startMatch({ seed: undefined, players: [1, 2, 3] });
            playSimpleTurns(runtime, 9);

            const loaded = GameRuntime.load(playDeal, JSON.parse(JSON.stringify(runtime.save())));

            for (const playerId of [1, 2, 3]) {
                assert.deepEqual(loaded.view(playerId), runtime.view(playerId));
            }
            assert.deepEqual(loaded.save(), runtime.save());
        });

        it('the same seed deals the same hands', () => {
            assert.deepEqual(startMatch({ seed: 'deal' }).view(1).hand, startMatch({ seed: 'deal' }).view(1).hand);
        });
    });
});
