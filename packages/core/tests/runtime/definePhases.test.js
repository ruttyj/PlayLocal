import { assert } from 'chai';
import { definePhases, EventLog, CoreErrors, CoreEvent } from '../../src/index.js';

// A state whose phase and turn are plain fields, so each test sets them directly.
const buildState = (phase, playerId = 1) => {
    return { phase, playerId, entered: [] };
};

// Records each onEnter, then moves the state on to the given phase.
const enterThenMoveTo = (nextPhase, nextPlayerId) => {
    return (state, events) => {
        state.entered.push(state.phase);
        events.emit('entered', { phase: state.phase });
        state.phase = nextPhase;
        if (nextPlayerId !== undefined) {
            state.playerId = nextPlayerId;
        }
    };
};

const buildMachine = (phases) => {
    return definePhases({
        phaseOf: (state) => state.phase,
        turnOf: (state) => state.playerId,
        phases,
    });
};

describe('definePhases', () => {
    describe('declaring', () => {
        it('refuses a declaration without phaseOf or phases', () => {
            assert.throws(() => definePhases({ phases: [{ name: 'a', allowedActions: [] }] }), /phaseOf/);
            assert.throws(() => definePhases({ phaseOf: () => null, phases: [] }), /at least one phase/);
        });

        it('refuses malformed phases and repeated names', () => {
            const phaseOf = () => null;

            assert.throws(() => definePhases({ phaseOf, phases: [{ allowedActions: [] }] }), /needs a name/);
            assert.throws(() => definePhases({ phaseOf, phases: [{ name: 'a' }] }), /allowedActions/);
            assert.throws(() => definePhases({ phaseOf, phases: [{ name: 'a', allowedActions: [], onEnter: 1 }] }), /onEnter/);
            assert.throws(() => definePhases({
                phaseOf,
                phases: [{ name: 'a', allowedActions: [] }, { name: 'a', allowedActions: [] }],
            }), /Two phases/);
        });
    });

    describe('reading', () => {
        const machine = buildMachine([
            { name: 'draw', allowedActions: ['draw'] },
            { name: 'play', allowedActions: ['play', 'pass'] },
        ]);

        it('reports the current phase and position', () => {
            assert.equal(machine.current(buildState('play')), 'play');
            assert.deepEqual(machine.position(buildState('play', 2)), { playerId: 2, phase: 'play' });
            assert.deepEqual(machine.position(buildState(null, null)), { playerId: null, phase: null });
        });

        it('throws when phaseOf names a phase that wasn\'t declared', () => {
            assert.throws(() => machine.current(buildState('nap')), /"nap"/);
        });

        it('lists the actions the current phase allows, none outside any phase', () => {
            assert.deepEqual(machine.allowedActions(buildState('play')), ['play', 'pass']);
            assert.deepEqual(machine.allowedActions(buildState(null)), []);
            assert.sameMembers(machine.mentionedActionTypes(), ['draw', 'play', 'pass']);
        });

        it('a position has a null player when the game has no turns', () => {
            const turnless = definePhases({ phaseOf: () => 'only', phases: [{ name: 'only', allowedActions: [] }] });

            assert.deepEqual(turnless.position({}), { playerId: null, phase: 'only' });
        });
    });

    describe('guard', () => {
        const machine = buildMachine([{ name: 'draw', allowedActions: ['draw'] }]);

        it('passes a command the phase allows', () => {
            assert.isNull(machine.guard(buildState('draw'), { type: 'draw' }));
        });

        it('refuses a command the phase doesn\'t allow, or one sent outside any phase', () => {
            assert.equal(machine.guard(buildState('draw'), { type: 'play' }).code, CoreErrors.WRONG_PHASE);
            assert.equal(machine.guard(buildState(null), { type: 'draw' }).code, CoreErrors.WRONG_PHASE);
        });

        it('names the phases that allow the command and the phase the game is in', () => {
            const twoPhases = buildMachine([
                { name: 'draw', allowedActions: ['draw', 'pass'] },
                { name: 'play', allowedActions: ['play', 'pass'] },
                { name: 'done', allowedActions: [] },
            ]);

            assert.equal(twoPhases.guard(buildState('play'), { type: 'draw' }).message, 'draw is sent in the draw phase, not in the play phase');
            assert.equal(twoPhases.guard(buildState('done'), { type: 'pass' }).message, 'pass is sent in the draw or play phase, not in the done phase');
            assert.equal(twoPhases.guard(buildState('done'), { type: 'cheat' }).message, "cheat isn't allowed in any phase");
        });
    });

    describe('settle', () => {
        it('runs onEnter through a chain of phases and reports only where it stops', () => {
            const machine = buildMachine([
                { name: 'discard', allowedActions: [] },
                { name: 'done', allowedActions: [], onEnter: enterThenMoveTo('refill', 2) },
                { name: 'refill', allowedActions: [], onEnter: enterThenMoveTo('play') },
                { name: 'play', allowedActions: [] },
            ]);
            const state = buildState('discard');
            const before = machine.position(state);
            state.phase = 'done';
            const events = new EventLog();

            machine.settle(state, before, events);

            assert.deepEqual(state.entered, ['done', 'refill']);
            assert.deepEqual(events.flush(), [
                { type: 'entered', phase: 'done' },
                { type: 'entered', phase: 'refill' },
                { type: CoreEvent.PHASE_CHANGED, playerId: 2, phase: 'play' },
            ]);
        });

        it('runs onEnter when the turn passes to another player in the same phase', () => {
            const machine = buildMachine([{ name: 'turn', allowedActions: [], onEnter: (state) => state.entered.push(state.playerId) }]);
            const state = buildState('turn', 1);
            const before = machine.position(state);
            state.playerId = 2;

            machine.settle(state, before, new EventLog());

            assert.deepEqual(state.entered, [2]);
        });

        it('does nothing when the position didn\'t move', () => {
            const machine = buildMachine([{ name: 'play', allowedActions: [], onEnter: enterThenMoveTo('play') }]);
            const state = buildState('play');
            const events = new EventLog();

            machine.settle(state, machine.position(state), events);

            assert.deepEqual(state.entered, []);
            assert.deepEqual(events.flush(), []);
        });

        it('treats a null before as outside any phase, as after setup', () => {
            const machine = buildMachine([{ name: 'play', allowedActions: [] }]);
            const events = new EventLog();

            machine.settle(buildState('play'), null, events);

            assert.deepEqual(events.flush(), [{ type: CoreEvent.PHASE_CHANGED, playerId: 1, phase: 'play' }]);
        });

        it('throws when phases keep moving each other on', () => {
            const machine = buildMachine([
                { name: 'ping', allowedActions: [], onEnter: enterThenMoveTo('pong') },
                { name: 'pong', allowedActions: [], onEnter: enterThenMoveTo('ping') },
            ]);
            const state = buildState('ping');

            assert.throws(() => machine.settle(state, null, new EventLog()), /kept moving on/);
        });
    });
});
