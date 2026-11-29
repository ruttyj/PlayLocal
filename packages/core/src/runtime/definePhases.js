import { error } from '../rules/result.js';
import { CoreErrors } from '../protocol/errors.js';
import { CoreEvent } from '../protocol/events.js';

// A game's phases, declared as data (D1). The phase is worked out from the state on every
// read instead of being stored, so it can't drift out of step with the cards:
//
//   definePhases({
//       phaseOf(state)  -> the phase name the game is in now, or null outside the phased part
//                          of the game (before it starts, for example)
//       turnOf(state)   -> whose turn it is, or null; optional (no turns: always null)
//       phases: [
//           { name, allowedActions: ['commandType', ...], onEnter?(state, events) },
//       ],
//   })
//
// The game's position is { playerId: turnOf, phase: phaseOf }. After every accepted command
// the runtime calls settle, which:
//   1. runs onEnter each time the position moves (a new phase, or a new player's turn in the
//      same phase). onEnter usually changes the facts so the game moves on: a 'done' phase
//      whose onEnter starts the next player's turn, a 'roundOver' phase that scores the round
//      and deals the next one. Entering a phase without onEnter stops the chain.
//   2. emits one phaseChanged { playerId, phase } when the final position differs from the
//      position before the command. Positions passed through on the way aren't reported.
//
// allowedActions lists the command types that make sense in each phase. legalActions reads
// it, and machine.guard turns it into a guard. The runtime doesn't enforce it on its own, so
// each action decides where in its guard list the phase check goes (which error a player
// sees first is part of the rules).

// onEnter chains longer than this mean the phases keep moving each other on forever.
const MAX_ENTRIES_PER_SETTLE = 100;

const OUTSIDE_ANY_PHASE = Object.freeze({ playerId: null, phase: null });

// --- Checking the declaration -----------------------------------------

const checkPhase = (phase) => {
    if (typeof phase !== 'object' || phase === null || typeof phase.name !== 'string') {
        throw new Error('Each phase needs a name');
    }
    if (!Array.isArray(phase.allowedActions)) {
        throw new Error(`Phase "${phase.name}" needs an allowedActions list (it may be empty)`);
    }
    if (phase.onEnter !== undefined && typeof phase.onEnter !== 'function') {
        throw new Error(`Phase "${phase.name}" has an onEnter that isn't a function`);
    }
};

const checkDeclaration = ({ phaseOf, turnOf, phases }) => {
    if (typeof phaseOf !== 'function') {
        throw new Error('definePhases needs a phaseOf(state) function');
    }
    if (turnOf !== undefined && typeof turnOf !== 'function') {
        throw new Error('turnOf must be a function when given');
    }
    if (!Array.isArray(phases) || phases.length === 0) {
        throw new Error('definePhases needs at least one phase');
    }
    phases.forEach(checkPhase);
};

const indexPhasesByName = (phases) => {
    const phasesByName = new Map();
    for (const phase of phases) {
        if (phasesByName.has(phase.name)) {
            throw new Error(`Two phases are called "${phase.name}"`);
        }
        phasesByName.set(phase.name, {
            name: phase.name,
            allowedActions: [...phase.allowedActions],
            onEnter: phase.onEnter || null,
        });
    }
    return phasesByName;
};

const isSamePosition = (first, second) => {
    return first.playerId === second.playerId && first.phase === second.phase;
};

// --- Machine ----------------------------------------------------------

class PhaseMachine {
    constructor({ phaseOf, turnOf, phases }) {
        this._phaseOf = phaseOf;
        this._turnOf = turnOf || (() => null);
        this._phasesByName = indexPhasesByName(phases);

        // A guard, so actions can list it directly: guards: [isTurnOwner, phases.guard].
        this.guard = (state, command) => {
            return this._refuseOutsideAllowedPhase(state, command);
        };
        Object.freeze(this);
    }

    // The phase name the game is in, or null outside the phased part of the game. Throws when
    // phaseOf names a phase that wasn't declared: a programming error.
    current(state) {
        const name = this._phaseOf(state);
        if (name === null) {
            return null;
        }
        if (!this._phasesByName.has(name)) {
            throw new Error(`phaseOf returned "${name}", which isn't a declared phase`);
        }
        return name;
    }

    // { playerId, phase }: whose turn it is and which phase it's in.
    position(state) {
        const playerId = this._turnOf(state);
        return {
            playerId: playerId === undefined ? null : playerId,
            phase: this.current(state),
        };
    }

    // The command types the current phase allows; [] outside any phase.
    allowedActions(state) {
        const name = this.current(state);
        if (name === null) {
            return [];
        }
        return [...this._phasesByName.get(name).allowedActions];
    }

    // Every command type some phase allows, for defineGame to check against the actions.
    mentionedActionTypes() {
        const types = new Set();
        for (const phase of this._phasesByName.values()) {
            for (const type of phase.allowedActions) {
                types.add(type);
            }
        }
        return [...types];
    }

    // Brings the game to rest after a change: runs onEnter for each position the game moves
    // into, then reports the move. before is the position taken before the change, or null
    // when the state was just set up (outside any phase).
    settle(state, before, events) {
        const startedAt = before || OUTSIDE_ANY_PHASE;
        this._runEnterHooks(state, startedAt, events);
        this._emitChangeIfAny(startedAt, state, events);
    }

    // --- Internal ---------------------------------------------------------

    _refuseOutsideAllowedPhase(state, command) {
        const name = this.current(state);
        if (name === null) {
            return error(CoreErrors.WRONG_PHASE, `${command.type} can't be sent outside the game's phases`);
        }

        const isAllowed = this._phasesByName.get(name).allowedActions.includes(command.type);
        if (!isAllowed) {
            return error(CoreErrors.WRONG_PHASE, this._describeWrongPhase(command.type, name));
        }
        return null;
    }

    // 'draw is sent in the draw phase, not in the play phase', naming every phase that allows
    // the command type.
    _describeWrongPhase(type, currentName) {
        const phaseNames = [];
        for (const phase of this._phasesByName.values()) {
            if (phase.allowedActions.includes(type)) {
                phaseNames.push(phase.name);
            }
        }

        if (phaseNames.length === 0) {
            return `${type} isn't allowed in any phase`;
        }
        return `${type} is sent in the ${phaseNames.join(' or ')} phase, not in the ${currentName} phase`;
    }

    _runEnterHooks(state, startedAt, events) {
        let last = startedAt;
        for (let entries = 0; entries < MAX_ENTRIES_PER_SETTLE; entries += 1) {
            const now = this.position(state);
            if (now.phase === null || isSamePosition(now, last)) {
                return;
            }

            const onEnter = this._phasesByName.get(now.phase).onEnter;
            if (!onEnter) {
                return;
            }
            last = now;
            onEnter(state, events);
        }
        throw new Error(`Phases kept moving on: more than ${MAX_ENTRIES_PER_SETTLE} onEnter calls in one settle`);
    }

    _emitChangeIfAny(before, state, events) {
        const after = this.position(state);
        if (isSamePosition(before, after)) {
            return;
        }
        events.emit(CoreEvent.PHASE_CHANGED, after);
    }
}

// Checks the declaration and builds the machine. Throws on a malformed declaration, so a
// mistake shows up when the game module loads.
const definePhases = (declaration) => {
    checkDeclaration(declaration || {});
    return new PhaseMachine(declaration);
};

export { definePhases, PhaseMachine };
