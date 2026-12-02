import crypto from 'node:crypto';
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

// The first 32-bit words of the stream, worked out here straight from HMAC-SHA256 so the test
// doesn't trust the generator's own code.
const hmacWords = (seed, blockIndex) => {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(blockIndex));
    const digest = crypto.createHmac('sha256', String(seed)).update(counter).digest();

    const words = [];
    for (let offset = 0; offset < digest.length; offset += 4) {
        words.push(digest.readUInt32BE(offset));
    }
    return words;
};

// A generator whose stream is the given words, to check how draws use them.
class ScriptedWords extends RandomNumberGen {
    constructor(words) {
        super('scripted');
        this._script = [...words];
    }

    nextUint32() {
        return this._script.shift();
    }
}

describe('RandomNumberGen', () => {
    // Recorded from the HMAC-SHA256 stream: saves replay through these numbers, so they must
    // never change without bumping every game's version.
    it('gives the same numbers for a string seed as it always has', () => {
        const rng = new RandomNumberGen('abc');

        assert.deepEqual([rng.rand(), rng.rand()], [0.46914068257271757, 0.5517926388561427]);
        assert.equal(rng.randIntBetween(1, 6), 2);
        assert.equal(rng.randIntBetween(0, 100), 87);
        assert.deepEqual(firstNumbers('deal', 2), [0.9418268772891558, 0.2710286478722327]);
    });

    it('streams HMAC-SHA256(seed, block counter), eight 32-bit words a block', () => {
        const rng = new RandomNumberGen('a seed');
        const expected = [...hmacWords('a seed', 0), ...hmacWords('a seed', 1)];

        const words = [];
        for (let index = 0; index < 16; index += 1) {
            words.push(rng.nextUint32());
        }
        assert.deepEqual(words, expected);
    });

    // The old generator (xmur3 + mulberry32) kept 32 bits of state, so a player could rebuild
    // the deck from their own hand by trying every state. These are its first numbers for 'abc'.
    it('is not the old 32-bit generator', () => {
        assert.notDeepEqual(firstNumbers('abc', 2), [0.8865935776848346, 0.5006652397569269]);
        assert.notDeepEqual(firstNumbers('deal', 2), [0.858711676672101, 0.03209549514576793]);
    });

    it('depends on every character of a long seed', () => {
        const seed = '0123456789abcdef0123456789abcdef';
        const lastCharacterChanged = '0123456789abcdef0123456789abcdee';

        assert.notDeepEqual(firstNumbers(seed, 3), firstNumbers(lastCharacterChanged, 3));
    });

    it('takes a number seed, keyed as its decimal text', () => {
        const rng = new RandomNumberGen(42);

        assert.strictEqual(rng.getSeed(), 42);
        assert.deepEqual(firstNumbers(42, 5), firstNumbers('42', 5));
        assert.notDeepEqual(firstNumbers(42, 5), firstNumbers(43, 5));
    });

    it('treats an empty string as a seed like any other', () => {
        assert.strictEqual(new RandomNumberGen('').getSeed(), '');
        assert.deepEqual(firstNumbers('', 3), firstNumbers('', 3));
    });

    it('makes up a 128-bit seed when none is given, and keeps it so the numbers replay', () => {
        const rng = new RandomNumberGen();
        const seed = rng.getSeed();

        assert.match(seed, /^[0-9a-f]{32}$/);
        assert.notEqual(new RandomNumberGen().getSeed(), seed);
        assert.deepEqual(firstNumbers(seed, 3), [rng.rand(), rng.rand(), rng.rand()]);
    });

    it('refuses seeds that are neither strings nor finite numbers', () => {
        for (const seed of [{}, [], true, NaN, Infinity]) {
            assert.throws(() => new RandomNumberGen(seed), /seed/, String(seed));
        }
    });

    it('keeps rand within 0 up to but not including 1', () => {
        assert.equal(new ScriptedWords([0, 0]).rand(), 0);
        assert.isBelow(new ScriptedWords([0xFFFFFFFF, 0xFFFFFFFF]).rand(), 1);
    });

    it('keeps randIntBetween within both ends, included', () => {
        const rng = new RandomNumberGen('range');
        const seen = new Set();
        for (let roll = 0; roll < 500; roll += 1) {
            seen.add(rng.randIntBetween(1, 6));
        }

        assert.deepEqual([...seen].sort(), [1, 2, 3, 4, 5, 6]);
    });

    // 2^32 isn't a multiple of 3, so the top word would make 0 a shade likelier than 1 or 2:
    // it is thrown away and the next word drawn.
    it('draws again instead of favouring low numbers (rejection sampling)', () => {
        const rng = new ScriptedWords([0xFFFFFFFF, 5]);

        assert.equal(rng.randIntBetween(0, 2), 2);
    });

    it('keeps a word below the cut-off', () => {
        const rng = new ScriptedWords([0xFFFFFFFE, 5]);

        assert.equal(rng.randIntBetween(10, 12), 10 + (0xFFFFFFFE % 3));
    });

    it('refuses a range that is empty or wider than 2^32', () => {
        const rng = new RandomNumberGen('range');

        assert.throws(() => rng.randIntBetween(5, 4), /randIntBetween/);
        assert.throws(() => rng.randIntBetween(0, 2 ** 32), /randIntBetween/);
        assert.throws(() => rng.randIntBetween(0, NaN), /randIntBetween/);
        assert.equal(rng.randIntBetween(7, 7), 7);
    });
});
