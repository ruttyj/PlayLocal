const { assert } = require('chai');
const GameState = require('../../src/state/GameState');
const EventLog = require('../../src/rules/EventLog');
const { Event } = require('../../src/protocol/events');
const {
    Phase,
    currentPhase,
    cardsOverHandLimit,
    turnPosition,
    emitPhaseChangeIfAny,
} = require('../../src/rules/phases');

// A state with player 1's hand holding handSize cards and the turn facts given.
const buildState = ({ handSize = 0, hasDrawn = false, wantsToEnd = false } = {}) => {
    const state = new GameState({ seed: 'test', deckList: { CASH_1: 10 } });
    state.zones.addZone('hand:1');

    const setupEvents = new EventLog();
    for (let added = 0; added < handSize; added += 1) {
        state.zones.move(state.zones.topCard('deck'), 'hand:1', setupEvents);
    }

    state.turn = { playerId: 1, hasDrawn, actionsUsed: 0, wantsToEnd };
    return state;
};

const withOpenRequest = (state) => {
    state.requests = { hasUnresolved: () => true };
    return state;
};

describe('phases', () => {
    describe('currentPhase', () => {
        it('is null before the game has a turn', () => {
            const state = new GameState({ seed: 'test', deckList: { CASH_1: 1 } });

            assert.isNull(currentPhase(state));
        });

        it('is draw until the player has drawn', () => {
            assert.equal(currentPhase(buildState()), Phase.DRAW);
        });

        it('stays draw even with an open request', () => {
            assert.equal(currentPhase(withOpenRequest(buildState())), Phase.DRAW);
        });

        it('is action once drawn', () => {
            assert.equal(currentPhase(buildState({ hasDrawn: true })), Phase.ACTION);
        });

        it('is responses while a request is open, even if the player wants to end', () => {
            const state = withOpenRequest(buildState({ hasDrawn: true, wantsToEnd: true }));

            assert.equal(currentPhase(state), Phase.RESPONSES);
        });

        it('is discard when ending with more than the hand limit', () => {
            const state = buildState({ handSize: 8, hasDrawn: true, wantsToEnd: true });

            assert.equal(currentPhase(state), Phase.DISCARD);
        });

        it('is done when ending at the hand limit', () => {
            const state = buildState({ handSize: 7, hasDrawn: true, wantsToEnd: true });

            assert.equal(currentPhase(state), Phase.DONE);
        });
    });

    describe('cardsOverHandLimit', () => {
        it('counts the cards above the limit', () => {
            assert.equal(cardsOverHandLimit(buildState({ handSize: 9 }), 1), 2);
        });

        it('is 0 at or under the limit', () => {
            assert.equal(cardsOverHandLimit(buildState({ handSize: 7 }), 1), 0);
            assert.equal(cardsOverHandLimit(buildState({ handSize: 3 }), 1), 0);
        });
    });

    describe('emitPhaseChangeIfAny', () => {
        it('emits the new position when the phase changed', () => {
            const state = buildState();
            const before = turnPosition(state);
            state.turn.hasDrawn = true;
            const events = new EventLog();

            emitPhaseChangeIfAny(before, state, events);

            assert.deepEqual(events.flush(), [{ type: Event.PHASE_CHANGED, playerId: 1, phase: Phase.ACTION }]);
        });

        it('emits when the turn passed to another player in the same phase', () => {
            const state = buildState();
            const before = turnPosition(state);
            state.turn = { playerId: 2, hasDrawn: false, actionsUsed: 0, wantsToEnd: false };
            const events = new EventLog();

            emitPhaseChangeIfAny(before, state, events);

            assert.deepEqual(events.flush(), [{ type: Event.PHASE_CHANGED, playerId: 2, phase: Phase.DRAW }]);
        });

        it('emits nothing when nothing changed', () => {
            const state = buildState({ hasDrawn: true });
            const before = turnPosition(state);
            const events = new EventLog();

            emitPhaseChangeIfAny(before, state, events);

            assert.deepEqual(events.flush(), []);
        });
    });
});
