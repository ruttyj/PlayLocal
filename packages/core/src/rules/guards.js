// Guards (B2): small named checks that each action lists in order. A guard takes
// (state, command) and returns null when the command may go ahead, or an error saying why not.
// Guards only read state, so a refused command never leaves the game half-changed.
// They run in order and stop at the first error, so a later guard can rely on an earlier one.

const runGuards = (guards, state, command) => {
    for (const guard of guards) {
        const problem = guard(state, command);
        if (problem) {
            return problem;
        }
    }
    return null;
};

export { runGuards };
