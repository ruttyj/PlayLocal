import { assert } from 'chai';
import { error } from '../../src/rules/result.js';
import { runGuards } from '../../src/rules/guards.js';
import { CoreErrors } from '../../src/protocol/errors.js';

describe('guards', () => {
    describe('runGuards', () => {
        it('returns null when every guard passes', () => {
            const passes = () => null;

            assert.isNull(runGuards([passes, passes], {}, {}));
        });

        it('stops at the first error, so later guards never run', () => {
            const ran = [];
            const passes = () => {
                ran.push('passes');
                return null;
            };
            const refuses = () => {
                ran.push('refuses');
                return error(CoreErrors.NOT_YOUR_TURN, 'no');
            };
            const neverRuns = () => {
                ran.push('neverRuns');
                return null;
            };

            const problem = runGuards([passes, refuses, neverRuns], {}, {});

            assert.equal(problem.code, CoreErrors.NOT_YOUR_TURN);
            assert.deepEqual(ran, ['passes', 'refuses']);
        });
    });
});
