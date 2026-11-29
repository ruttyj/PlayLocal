// The commands a game accepts, one action per command type (A1). Each game builds its own
// registry and hands it to defineGame, so nothing is shared between games through module
// globals.
//
// An action is { type, guards, apply }:
//   type    the command type it handles, e.g. 'drawCards'
//   guards  checks run in order before anything changes (see runGuards); each returns null
//           or an error saying why the command is refused
//   apply   (state, command, events) changes the state and emits events; it only runs once
//           every guard has passed, so it may rely on what they checked

// --- Checking an action -----------------------------------------------

const describeAction = (action, index) => {
    if (action && typeof action.type === 'string') {
        return `action "${action.type}"`;
    }
    return `action ${index}`;
};

const checkAction = (action, index) => {
    const name = describeAction(action, index);
    if (typeof action !== 'object' || action === null) {
        throw new Error(`${name} must be an object`);
    }
    if (typeof action.type !== 'string' || action.type === '') {
        throw new Error(`${name} needs a type`);
    }
    if (!Array.isArray(action.guards)) {
        throw new Error(`${name} needs a guards list (it may be empty)`);
    }
    for (const guard of action.guards) {
        if (typeof guard !== 'function') {
            throw new Error(`${name} has a guard that isn't a function`);
        }
    }
    if (typeof action.apply !== 'function') {
        throw new Error(`${name} needs an apply function`);
    }
};

// --- Registry ---------------------------------------------------------

class ActionRegistry {
    // actions: the game's actions, in the order the game lists them.
    constructor(actions) {
        this._actionsByType = new Map();
        for (const action of actions) {
            this._actionsByType.set(action.type, action);
        }
        Object.freeze(this);
    }

    // The action handling this command type, or null when there is none. The type comes from
    // a client, so anything (including a non-string) is simply not found.
    get(type) {
        return this._actionsByType.get(type) || null;
    }

    has(type) {
        return this._actionsByType.has(type);
    }

    // Every command type, in the order the actions were listed.
    types() {
        return [...this._actionsByType.keys()];
    }
}

// Builds a registry from a list of actions. Throws when an action is malformed or two actions
// handle the same type: both are programming errors, caught when the game module loads.
const defineActions = (actions) => {
    if (!Array.isArray(actions)) {
        throw new Error('defineActions needs a list of actions');
    }

    const seenTypes = new Set();
    actions.forEach(checkAction);
    for (const action of actions) {
        if (seenTypes.has(action.type)) {
            throw new Error(`Two actions handle "${action.type}"`);
        }
        seenTypes.add(action.type);
    }
    return new ActionRegistry(actions);
};

export { defineActions, ActionRegistry };
