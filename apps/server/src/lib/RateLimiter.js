// A sliding-window rate limit per key: at most `limit` hits in any `windowMs`.
//
// Once a window, keys whose hits have all aged out are dropped, so a limiter keyed by address
// doesn't grow for ever as new addresses come and go (the map holds at most two windows' keys).

export class RateLimiter {
    /** `now()` returns the current time in ms. */
    constructor({ limit, windowMs, now = Date.now }) {
        this.limit = limit;
        this.windowMs = windowMs;
        this.now = now;
        this.hitsByKey = new Map();
        this.lastSweep = now();
    }

    /** Records a hit for `key` and returns true, or returns false when `key` is over the limit. */
    tryConsume(key) {
        const now = this.now();
        const windowStart = now - this.windowMs;
        this.#sweepIfDue(now, windowStart);

        const recentHits = (this.hitsByKey.get(key) || []).filter((time) => time > windowStart);
        if (recentHits.length >= this.limit) {
            this.hitsByKey.set(key, recentHits);
            return false;
        }

        recentHits.push(now);
        this.hitsByKey.set(key, recentHits);
        return true;
    }

    /** Forgets `key` (its socket closed). */
    forget(key) {
        this.hitsByKey.delete(key);
    }

    /** How many keys are remembered (for tests). */
    get size() {
        return this.hitsByKey.size;
    }

    // Drops every key with no hit inside the window, at most once a window.
    #sweepIfDue(now, windowStart) {
        if (now - this.lastSweep < this.windowMs) {
            return;
        }

        this.lastSweep = now;
        for (const [key, hits] of this.hitsByKey) {
            const newestHit = hits[hits.length - 1];
            const isIdle = newestHit === undefined || newestHit <= windowStart;
            if (isIdle) {
                this.hitsByKey.delete(key);
            }
        }
    }
}
