// The turn timer ring (F1): a conic ring in the accent around an avatar that empties as the turn
// runs out and turns red in the last fifth. It is information, not decoration, so it keeps
// running under reduced motion.
import { useEffect, useState } from 'react';

const URGENT_BELOW = 0.2;
const TICK_MS = 250;

/** 0..1 of the time left before `deadline` (epoch ms) in a turn of `totalMs`. */
export function remainingFraction(deadline, totalMs, now) {
    if (!deadline || !totalMs) {
        return 1;
    }
    const left = (deadline - now) / totalMs;
    return Math.min(1, Math.max(0, left));
}

function useNow(isRunning) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!isRunning) {
            return undefined;
        }
        const timer = setInterval(() => setNow(Date.now()), TICK_MS);
        return () => clearInterval(timer);
    }, [isRunning]);
    return now;
}

/**
 * props (either form):
 *   progress            0..1 left, when the caller computes it
 *   deadline, totalMs   epoch ms the turn ends and its full length; the ring ticks itself
 * With neither (nothing to count down to) it draws no ring: a full ring would promise a timer
 * that isn't there.
 */
export function TurnTimerRing({ progress, deadline, totalMs, children }) {
    const isSelfTimed = progress === undefined && Boolean(deadline);
    const now = useNow(isSelfTimed);
    const hasTimer = progress !== undefined || isSelfTimed;
    if (!hasTimer) {
        return children;
    }

    let fraction = progress ?? 1;
    if (isSelfTimed) {
        fraction = remainingFraction(deadline, totalMs, now);
    }
    const isUrgent = fraction < URGENT_BELOW;

    return (
        <span
            className="pk-ring"
            data-urgent={isUrgent ? '' : undefined}
            style={{ '--p': Math.round(fraction * 100) }}
            role="timer"
            aria-label={`${Math.round(fraction * 100)}% of the turn left`}
        >
            <span className="pk-ring__track" aria-hidden="true" />
            {children}
        </span>
    );
}
