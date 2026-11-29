import { assert } from 'chai';
import { Errors } from '../../src/protocol/errors.js';

describe('protocol constants', () => {
    it('every error code equals its key', () => {
        for (const [key, value] of Object.entries(Errors)) {
            assert.equal(value, key);
        }
    });
});
