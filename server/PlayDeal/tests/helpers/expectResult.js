const { assert } = require('chai');

// Asserts the command was accepted and returns the result, so tests can read its events.
const expectOk = (result) => {
    const message = result.error && `${result.error.code}: ${result.error.message}`;
    assert.isTrue(result.ok, message);
    return result;
};

// Asserts the command was refused with this error code.
const expectError = (result, code) => {
    assert.isFalse(result.ok, 'Expected the command to be refused');
    assert.equal(result.error.code, code);
    return result;
};

// The events of one type from a result, in order.
const eventsOfType = (result, type) => {
    return result.events.filter(event => event.type === type);
};

module.exports = {
    expectOk,
    expectError,
    eventsOfType,
};
