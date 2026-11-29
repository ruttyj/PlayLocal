// A seeded random number generator: the same seed always gives the same numbers, which is what
// lets a save (seed + commands) replay exactly. Games get one from the runtime and must take
// all their randomness from it.
//
// The seed is hashed with xmur3 into a 32-bit number that seeds mulberry32. Both are small,
// well-known public-domain generators. Don't change either: every saved match replays through
// them, so a different sequence would replay old saves differently.

// --- Generators ---------------------------------------------------------

// Hashes a string into a function that returns a new 32-bit unsigned number on each call.
const xmur3 = (text) => {
    let hash = 1779033703 ^ text.length;
    for (let index = 0; index < text.length; index += 1) {
        hash = Math.imul(hash ^ text.charCodeAt(index), 3432918353);
        hash = (hash << 13) | (hash >>> 19);
    }

    return () => {
        hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
        hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
        hash ^= hash >>> 16;
        return hash >>> 0;
    };
};

// A generator of numbers in [0, 1) from a 32-bit seed.
const mulberry32 = (seed) => {
    let current = seed;
    return () => {
        current += 0x6D2B79F5;
        let mixed = current;
        mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
        mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
};

// --- Seeds --------------------------------------------------------------

const isUsableSeed = (seed) => {
    const isText = typeof seed === 'string';
    const isNumber = typeof seed === 'number' && Number.isFinite(seed);
    return isText || isNumber;
};

// --- Generator ----------------------------------------------------------

class RandomNumberGen {
    // seed: a string or a finite number. A number is hashed as its decimal text, so 42 and '42'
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
        this.setSeed(String(Math.random()));
    }

    // Starts again from seed. Throws on anything but a string or a finite number.
    setSeed(seed) {
        if (!isUsableSeed(seed)) {
            throw new Error(`A seed must be a string or a finite number, not ${JSON.stringify(seed)}`);
        }

        this._seed = seed;
        const hash = xmur3(String(seed));
        this._rand = mulberry32(hash());
    }

    // The seed as it was given (a string or a number).
    getSeed() {
        return this._seed;
    }

    // A number from 0 up to but not including 1.
    rand() {
        return this._rand();
    }

    // A number from min up to but not including max + 1.
    randBetween(min, max) {
        return (this.rand() * (1 + max - min)) + min;
    }

    // A whole number from min to max, both included.
    randIntBetween(min, max) {
        return Math.floor(this.randBetween(Math.floor(min), Math.floor(max)));
    }
}

export default RandomNumberGen;
