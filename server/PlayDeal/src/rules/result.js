// The one result shape every dispatch returns (B1):
//   accepted: { ok: true, events }
//   refused:  { ok: false, error: { code, message, details? } }

// details is optional structured data for the client (e.g. { owed: 5, offered: 3 }),
// added only where the UI needs it, so it's left off the error when not given.
const error = (code, message, details) => {
    const problem = { code, message };
    if (details !== undefined) {
        problem.details = details;
    }
    return problem;
};

const succeed = (events) => {
    return { ok: true, events };
};

const fail = (problem) => {
    return { ok: false, error: problem };
};

module.exports = { error, succeed, fail };
