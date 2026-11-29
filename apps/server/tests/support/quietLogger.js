// A console-like logger that keeps what it's given instead of printing it, so test output stays
// clean and tests can check what was logged.

export function createQuietLogger() {
    const lines = { log: [], warn: [], error: [] };
    return {
        lines,
        log: (...args) => lines.log.push(args),
        warn: (...args) => lines.warn.push(args),
        error: (...args) => lines.error.push(args),
    };
}
