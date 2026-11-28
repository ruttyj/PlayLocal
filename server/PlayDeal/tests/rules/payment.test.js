const { assert } = require('chai');
const { Errors } = require('../../src/protocol/errors');
const { checkPayment } = require('../../src/rules/payment');

// The code of the error checkPayment returns, or null when the payment is allowed.
const checkCode = (amountOwed, selectedValues, payableTotal) => {
    const problem = checkPayment(amountOwed, selectedValues, payableTotal);
    if (problem) {
        return problem.code;
    }
    return null;
};

// The examples from D3, owing 5.
describe('checkPayment', () => {
    it('allows an exact payment', () => {
        assert.isNull(checkCode(5, [3, 2], 12));
    });

    it('allows paying more with one card: no change is given', () => {
        assert.isNull(checkCode(5, [10], 12));
    });

    it('refuses paying too little while more is on the table', () => {
        assert.equal(checkCode(5, [3], 12), Errors.UNDERPAID);
    });

    it('allows paying too little when it is everything the player has', () => {
        assert.isNull(checkCode(5, [3], 3));
    });

    it('refuses a card the others already cover', () => {
        assert.equal(checkCode(5, [4, 3, 1], 12), Errors.OVERPAID);
    });

    it('allows paying more when every card is needed', () => {
        assert.isNull(checkCode(5, [4, 3], 12));
    });

    it('allows paying nothing with nothing on the table', () => {
        assert.isNull(checkCode(5, [], 0));
    });

    it('refuses paying nothing when there is something on the table', () => {
        assert.equal(checkCode(5, [], 1), Errors.UNDERPAID);
    });
});
