import crypto from 'node:crypto';

// A seeded random number generator: the same seed always gives the same numbers, which is what
// lets a save (seed + commands) replay exactly. Games get one from the runtime and must take
// all their randomness from it.
//
// The numbers are a keyed stream: block n is HMAC-SHA256(key = the seed's text, message = n as
// 8 big-endian bytes), read as eight 32-bit numbers. A player sees some of the outputs (their own
// cards say where the shuffle put them), so the generator must not let anyone work back from
// outputs to the rest of the stream. A small generator can be brute-forced: the old one
// (xmur3 + mulberry32) had 32 bits of state, so a player could rebuild every hand from their
// own in minutes. HMAC keeps the whole seed (the server's is 128 random bits) and can't be run
// backwards without it.
//
// Don't change the stream: every saved match replays through it, so a different sequence would
// replay old saves differently. If it ever must change, bump every game's version.

// --- Stream -------------------------------------------------------------

const WORDS_PER_BLOCK = 8; // a SHA-256 digest is 32 bytes
const TWO_POW_32 = 2 ** 32;
const TWO_POW_53 = 2 ** 53;

// Block `index` of the stream keyed by `key`, as eight 32-bit unsigned numbers.
const streamBlock = (key, index) => {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(index));
    const digest = crypto.createHmac('sha256', key).update(counter).digest();

    const words = [];
    for (let offset = 0; offset < digest.length; offset += 4) {
        words.push(digest.readUInt32BE(offset));
    }
    return words;
};

// --- Seeds --------------------------------------------------------------

const isUsableSeed = (seed) => {
    const isText = typeof seed === 'string';
    const isNumber = typeof seed === 'number' && Number.isFinite(seed);
    return isText || isNumber;
};

// A new seed with as much randomness as the server's match seeds (128 bits).
const randomSeed = () => {
    return crypto.randomBytes(16).toString('hex');
};

// --- Generator ----------------------------------------------------------

class RandomNumberGen {
    // seed: a string or a finite number. A number is keyed as its decimal text, so 42 and '42'
    // give the same numbers. Without a seed (null or undefined) a random one is made; getSeed
    // returns it so the match can still be saved and replayed.
    constructor(seed = null) {
        if (seed === null || seed === undefined) {
            this.resetSeed();
        } else {
            this.setSeed(seed);
        }
    }

    // Starts again from a new random seed.
    resetSeed() {
        this.setSeed(randomSeed());
    }

    // Starts again from seed. Throws on anything but a string or a finite number.
    setSeed(seed) {
        if (!isUsableSeed(seed)) {
            throw new Error(`A seed must be a string or a finite number, not ${JSON.stringify(seed)}`);
        }

        this._seed = seed;
        this._key = Buffer.from(String(seed), 'utf8');
        this._blockIndex = 0;
        this._words = [];
    }

    // The seed as it was given (a string or a number).
    getSeed() {
        return this._seed;
    }

    // The next 32-bit unsigned number of the stream.
    nextUint32() {
        if (this._words.length === 0) {
            this._words = streamBlock(this._key, this._blockIndex);
            this._blockIndex += 1;
        }
        return this._words.shift();
    }

    // A number from 0 up to but not including 1, with 53 random bits (all a double holds).
    rand() {
        const high = this.nextUint32() >>> 11; // 21 bits
        const low = this.nextUint32(); // 32 bits
        return ((high * TWO_POW_32) + low) / TWO_POW_53;
    }

    // A number from min up to but not including max + 1.
    randBetween(min, max) {
        return (this.rand() * (1 + max - min)) + min;
    }

    // A whole number from min to max, both included, every one equally likely. min and max are
    // rounded down first. Throws when max is below min or the range is wider than 2^32.
    randIntBetween(min, max) {
        const low = Math.floor(min);
        const high = Math.floor(max);
        const size = high - low + 1;
        // Written so NaN (a non-number min or max) fails too.
        const isUsableRange = size >= 1 && size <= TWO_POW_32;
        if (!isUsableRange) {
            throw new Error(`randIntBetween needs min <= max and at most 2^32 values, not ${min}..${max}`);
        }

        return low + this.uniformBelow(size);
    }

    // A whole number from 0 to size - 1, unbiased. Plain `word % size` would favour the low
    // numbers whenever size doesn't divide 2^32, so words from the incomplete top slice are
    // thrown away and drawn again (rejection sampling; at worst half are redrawn).
    uniformBelow(size) {
        const limit = TWO_POW_32 - (TWO_POW_32 % size);
        let word = this.nextUint32();
        while (word >= limit) {
            word = this.nextUint32();
        }
        return word % size;
    }
}

export default RandomNumberGen;
