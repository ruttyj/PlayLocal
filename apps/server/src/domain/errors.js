import { ERROR_CODE } from '@play/protocol';

// The server's expected failures. Imports nothing but the protocol's codes.

/**
 * An expected failure with an HTTP status. Thrown inside a room action it rolls the transaction
 * back and becomes `status` + toBody(); over realtime it becomes a `result` with `error`.
 */
export class ActionError extends Error {
    constructor(status, code, message, extra = {}) {
        super(message);
        this.status = status;
        this.code = code;
        this.extra = extra;
    }

    /** `{ code, message, ...extra }`: the protocol's ErrorBody. */
    toBody() {
        return { code: this.code, message: this.message, ...this.extra };
    }
}

export function badRequest(message) {
    return new ActionError(400, ERROR_CODE.BAD_REQUEST, message);
}

/** A protocol Checked result's error as an ActionError (400 unless the code says otherwise). */
export function fromCheckFailure(error) {
    if (error.code === ERROR_CODE.UNKNOWN_ACTION) {
        return new ActionError(404, error.code, error.message);
    }
    return new ActionError(400, error.code, error.message);
}
