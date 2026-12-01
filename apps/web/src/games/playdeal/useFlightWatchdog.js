// A safety net for card flights (ui-kit useZoneTransitions): a card stays hidden on the table
// while its flight runs, and a flight only ends when its animation completes. When the browser
// stops animation frames (a background tab, a hidden pane) that can be never, which would leave
// cards missing from the table. Past MAX_HIDDEN_MS a card is shown whether or not its flight
// has landed. (A promotion candidate for ui-kit: end flights on a timer as well.)
import { useEffect, useRef, useState } from 'react';

// Longer than the slowest flight (the cinematic preset with a full batch of stagger).
const MAX_HIDDEN_MS = 1800;

/** The card ids to keep hidden: those in flight, but only for MAX_HIDDEN_MS each. */
export function useFlightWatchdog(inFlight) {
    const firstSeenRef = useRef(new Map());
    const [, setTick] = useState(0);
    const now = Date.now();

    const firstSeen = firstSeenRef.current;
    for (const cardId of inFlight) {
        if (!firstSeen.has(cardId)) {
            firstSeen.set(cardId, now);
        }
    }
    for (const cardId of [...firstSeen.keys()]) {
        if (!inFlight.has(cardId)) {
            firstSeen.delete(cardId);
        }
    }

    // Re-render once the oldest flight is overdue, so its card shows up.
    useEffect(() => {
        if (inFlight.size === 0) {
            return undefined;
        }
        const timer = setTimeout(() => setTick((tick) => tick + 1), MAX_HIDDEN_MS);
        return () => clearTimeout(timer);
    }, [inFlight]);

    const hidden = new Set();
    for (const cardId of inFlight) {
        if (now - firstSeen.get(cardId) < MAX_HIDDEN_MS) {
            hidden.add(cardId);
        }
    }
    return hidden;
}
