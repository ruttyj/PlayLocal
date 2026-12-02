import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { newSeed } from '../../src/lib/random.js';

describe('newSeed', () => {
    // The game RNG is keyed by the whole seed, so the seed is what keeps the deck order secret.
    it('is 128 random bits as hex, different every time', () => {
        const seeds = new Set();
        for (let index = 0; index < 50; index += 1) {
            const seed = newSeed();
            assert.match(seed, /^[0-9a-f]{32}$/);
            seeds.add(seed);
        }
        assert.equal(seeds.size, 50);
    });
});
