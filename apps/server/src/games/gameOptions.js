import { isPlainObject } from '@play/protocol';

// Checks a room's options for a game the same way GameRuntime.create will, but as a result rather
// than a throw: the host is told what's wrong instead of the match failing to start.

/**
 * The game's defaultOptions with `overrides` on top, or a problem as a sentence.
 * Returns { ok: true, options } or { ok: false, message }.
 */
export function resolveGameOptions(definition, overrides = {}) {
    if (!isPlainObject(overrides)) {
        return { ok: false, message: 'Options are an object' };
    }
    for (const key of Object.keys(overrides)) {
        if (!Object.hasOwn(definition.defaultOptions, key)) {
            return { ok: false, message: `${definition.name} has no option "${key}"` };
        }
    }

    const options = { ...structuredClone(definition.defaultOptions), ...structuredClone(overrides) };
    const problem = definition.validateOptions(options);
    if (problem) {
        return { ok: false, message: problem };
    }
    return { ok: true, options };
}
