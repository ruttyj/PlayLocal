import { error, succeed, fail } from '../rules/result.js';
import { runGuards } from '../rules/guards.js';
import EventLog from '../rules/EventLog.js';
import { CoreErrors } from '../protocol/errors.js';

// One command through a game's rules: refuse it, or apply it and bring the phases to rest.
// GameRuntime.dispatch is this plus the command log; it is exported on its own for harnesses
// that hold their own state, such as a game's test harness with a lobby.

// --- Refusals ---------------------------------------------------------

// Commands arrive from clients as JSON, so anything that isn't an object is refused rather
// than thrown on.
const isCommandShaped = (command) => {
    return typeof command === 'object' && command !== null && !Array.isArray(command);
};

// Why the command can't run, or null when it can: the checks every game shares first, then
// the action's own guards. The order matters: it decides which error a player sees.
const findRefusal = (definition, state, command) => {
    if (!isCommandShaped(command)) {
        return error(CoreErrors.BAD_COMMAND, 'A command must be an object with a type');
    }
    if (definition.outcome(state) !== null) {
        return error(CoreErrors.GAME_OVER, 'The game is over');
    }

    const action = definition.actions.get(command.type);
    if (!action) {
        return error(CoreErrors.UNKNOWN_ACTION, `No action called "${command.type}"`);
    }
    return runGuards(action.guards, state, command);
};

// --- Check and run ----------------------------------------------------

// Whether runCommand would accept the command, without running it: null when it would, else
// the error it would refuse with. Guards only read the state, so this changes nothing.
const checkCommand = (definition, state, command) => {
    return findRefusal(definition, state, command);
};

// definition: from defineGame. state: the game's live state, changed in place when the
// command is accepted and left untouched when it is refused.
// Returns { ok: true, events } or { ok: false, error: { code, message, details? } }.
const runCommand = (definition, state, command) => {
    const problem = findRefusal(definition, state, command);
    if (problem) {
        return fail(problem);
    }

    const action = definition.actions.get(command.type);
    const positionBefore = definition.phases.position(state);
    const events = new EventLog();

    action.apply(state, command, events);
    definition.phases.settle(state, positionBefore, events);
    return succeed(events.flush());
};

export { runCommand, checkCommand };
