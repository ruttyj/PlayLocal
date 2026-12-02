import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RateLimiter } from '../../src/lib/RateLimiter.js';

const limiterAt = (clock, limit = 2) => {
    return new RateLimiter({ limit, windowMs: 1000, now: () => clock.time });
};

describe('RateLimiter', () => {
    it('allows `limit` hits per key in any window', () => {
        const clock = { time: 0 };
        const limiter = limiterAt(clock);

        assert.equal(limiter.tryConsume('a'), true);
        assert.equal(limiter.tryConsume('a'), true);
        assert.equal(limiter.tryConsume('a'), false);
        assert.equal(limiter.tryConsume('b'), true);

        clock.time = 1001;
        assert.equal(limiter.tryConsume('a'), true);
    });

    // Keyed by address, one entry per new address would otherwise stay for ever.
    it('forgets keys that have been idle for a whole window', () => {
        const clock = { time: 0 };
        const limiter = limiterAt(clock);
        for (let index = 0; index < 100; index += 1) {
            limiter.tryConsume(`address-${index}`);
        }
        assert.equal(limiter.size, 100);

        clock.time = 1500;
        limiter.tryConsume('newcomer');

        assert.equal(limiter.size, 1);
    });

    it('keeps a key that was hit inside the window', () => {
        const clock = { time: 0 };
        const limiter = limiterAt(clock);
        limiter.tryConsume('old');
        clock.time = 900;
        limiter.tryConsume('recent');

        clock.time = 1100;
        limiter.tryConsume('recent');

        assert.equal(limiter.size, 1);
        assert.equal(limiter.tryConsume('recent'), false, 'its hits still count');
    });
});
