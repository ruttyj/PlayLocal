import { assert } from 'chai';
import RandomNumberGen from '../../src/utils/RandomNumberGen.js';

const firstNumbers = (seed, count) => {
    const rng = new RandomNumberGen(seed);
    const numbers = [];
    for (let index = 0; index < count; index += 1) {
        numbers.push(rng.rand());
    }
    return numbers;
};

describe('RandomNumberGen', () => {
    // Recorded from the generator before it was rewritten: saves replay through these numbers,
    // so they must never change.
    it('gives the same numbers for a string seed as it always has', () => {
        const rng = new RandomNumberGen('abc');

        assert.deepEqual([rng.rand(), rng.rand()], [0.8865935776848346, 0.5006652397569269]);
        assert.equal(rng.randIntBetween(1, 6), 1);
        assert.equal(rng.randIntBetween(0, 100), 51);
        assert.deepEqual(firstNumbers('deal', 2), [0.858711676672101, 0.03209549514576793]);
    });

    it('takes a number seed, hashed as its decimal text', () => {
        const rng = new RandomNumberGen(42);

        assert.strictEqual(rng.getSeed(), 42);
        assert.deepEqual(firstNumbers(42, 5), firstNumbers('42', 5));
        assert.notDeepEqual(firstNumbers(42, 5), firstNumbers(43, 5));
    });

    it('treats an empty string as a seed like any other', () => {
        assert.strictEqual(new RandomNumberGen('').getSeed(), '');
        assert.deepEqual(firstNumbers('', 3), firstNumbers('', 3));
    });

    it('makes up a seed when none is given, and keeps it so the numbers replay', () => {
        const rng = new RandomNumberGen();
        const seed = rng.getSeed();

        assert.isString(seed);
        assert.deepEqual(firstNumbers(seed, 3), [rng.rand(), rng.rand(), rng.rand()]);
    });

    it('refuses seeds that are neither strings nor finite numbers', () => {
        for (const seed of [{}, [], true, NaN, Infinity]) {
            assert.throws(() => new RandomNumberGen(seed), /seed/, String(seed));
        }
    });

    it('keeps randIntBetween within both ends, included', () => {
        const rng = new RandomNumberGen('range');
        const seen = new Set();
        for (let roll = 0; roll < 500; roll += 1) {
            seen.add(rng.randIntBetween(1, 6));
        }

        assert.deepEqual([...seen].sort(), [1, 2, 3, 4, 5, 6]);
    });
});
