// Who is talking, from the loudness of each voice stream: an AnalyserNode per stream, read a few
// times a second. Nothing leaves the phone; this only lights up seats.

const POLL_MS = 120;
// Root-mean-square level (0..1) above which a stream counts as talking. Above room hiss and
// breathing with the browser's noise suppression on; a normal voice is well over it.
const TALKING_LEVEL = 0.035;
// Keeps the ring on through the short gaps between words, so it doesn't flicker.
const HOLD_MS = 450;

/** The RMS level (0..1) of 8-bit time-domain samples centred on 128. */
export function levelOf(samples) {
    if (samples.length === 0) {
        return 0;
    }
    let sumOfSquares = 0;
    for (const sample of samples) {
        const centred = (sample - 128) / 128;
        sumOfSquares += centred * centred;
    }
    return Math.sqrt(sumOfSquares / samples.length);
}

export class SpeakingMeter {
    #context;
    #onChange;
    #now;
    // key -> { stream, source, analyser, samples, lastLoudAt }
    #sources = new Map();
    #speaking = new Set();
    #timer = null;

    /**
     * `context` is an AudioContext (voice may join before any tap, so it can start
     * suspended until the player first touches the page);
     * `onChange(speakingKeys)` gets a new Set whenever who is talking changes.
     */
    constructor({ context, onChange, now = () => performance.now() }) {
        this.#context = context;
        this.#onChange = onChange;
        this.#now = now;
    }

    /** Starts measuring `stream` under `key` (a player id); a new stream for a key replaces the old. */
    watch(key, stream) {
        const current = this.#sources.get(key);
        if (current?.stream === stream) {
            return;
        }
        this.unwatch(key);

        const source = this.#context.createMediaStreamSource(stream);
        const analyser = this.#context.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        this.#sources.set(key, { stream, source, analyser, samples: new Uint8Array(analyser.fftSize), lastLoudAt: -Infinity });
        this.#startPolling();
    }

    /** Stops measuring `key`. */
    unwatch(key) {
        const current = this.#sources.get(key);
        if (!current) {
            return;
        }
        current.source.disconnect();
        this.#sources.delete(key);
        if (this.#speaking.delete(key)) {
            this.#onChange(new Set(this.#speaking));
        }
    }

    /** The keys being measured. */
    keys() {
        return [...this.#sources.keys()];
    }

    /** Stops everything and closes the audio context. */
    close() {
        clearInterval(this.#timer);
        this.#timer = null;
        for (const key of [...this.#sources.keys()]) {
            this.unwatch(key);
        }
        this.#context.close?.();
    }

    #startPolling() {
        if (this.#timer === null) {
            this.#timer = setInterval(() => this.#poll(), POLL_MS);
        }
    }

    #poll() {
        // A context made before a tap starts suspended on some browsers; try again each poll.
        if (this.#context.state === 'suspended') {
            this.#context.resume?.();
        }

        const now = this.#now();
        const speaking = new Set();
        for (const [key, entry] of this.#sources) {
            entry.analyser.getByteTimeDomainData(entry.samples);
            if (levelOf(entry.samples) >= TALKING_LEVEL) {
                entry.lastLoudAt = now;
            }
            if (now - entry.lastLoudAt <= HOLD_MS) {
                speaking.add(key);
            }
        }

        if (!sameKeys(speaking, this.#speaking)) {
            this.#speaking = speaking;
            this.#onChange(new Set(speaking));
        }
    }
}

function sameKeys(first, second) {
    if (first.size !== second.size) {
        return false;
    }
    for (const key of first) {
        if (!second.has(key)) {
            return false;
        }
    }
    return true;
}
