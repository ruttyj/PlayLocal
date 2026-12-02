// The final moment before the results. The server marks the room finished as the last command is
// applied, so without this the results would replace the table at once and the winning play (the
// last bust, the set that won it) would never show. When a match ends while this screen watches
// it, the match screen stays up until the table says it has played the final update
// (onPlayedThrough) or a short cap runs out, whichever comes first.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ROOM_STATUS } from '@play/protocol';
import { useIsMotionReduced } from '@play/ui-kit';

// The longest the results wait. Under reduced motion nothing travels, so the table's beats are
// short and the cap is too.
export const FINAL_MOMENT_CAP_MS = 4000;
export const REDUCED_FINAL_MOMENT_CAP_MS = 2000;

/**
 * Whether the table has played the match's final update: the update that ended it (it has an
 * outcome) has arrived and the table reports it played through that command of that match.
 * playedThrough: { matchId, commandCount } or null.
 */
export function hasPlayedFinalUpdate(match, playedThrough) {
    if (!match?.outcome || !playedThrough || playedThrough.matchId !== match.matchId) {
        return false;
    }
    return playedThrough.commandCount >= match.commandCount;
}

/**
 * Starts holding when the room goes from playing to finished while mounted. Worked out during
 * render (not in an effect), so the results never replace the table for even one frame.
 */
function useHoldOnFinish(status) {
    const [watch, setWatch] = useState({ status, isHolding: false });
    if (watch.status === status) {
        return [watch.isHolding, setWatch];
    }

    const isHolding = watch.status === ROOM_STATUS.PLAYING && status === ROOM_STATUS.FINISHED;
    setWatch({ status, isHolding });
    return [isHolding, setWatch];
}

/**
 * status: the room's status; match: this seat's latest MatchUpdate.
 * Returns { isShowingFinalMoment, onPlayedThrough } where onPlayedThrough(commandCount) is the
 * Table prop the table calls as its playback catches up.
 */
export function useFinalMoment(status, match) {
    const reduced = useIsMotionReduced();
    const [isHolding, setWatch] = useHoldOnFinish(status);
    const [playedThrough, setPlayedThrough] = useState(null);
    const matchIdRef = useRef(match?.matchId);
    matchIdRef.current = match?.matchId;
    const isDone = hasPlayedFinalUpdate(match, playedThrough);

    const release = useCallback(() => {
        setWatch((watch) => ({ ...watch, isHolding: false }));
    }, [setWatch]);

    useEffect(() => {
        if (!isHolding) {
            return undefined;
        }
        const capMs = reduced ? REDUCED_FINAL_MOMENT_CAP_MS : FINAL_MOMENT_CAP_MS;
        const timer = setTimeout(release, capMs);
        return () => clearTimeout(timer);
    }, [isHolding, reduced, release]);

    const onPlayedThrough = useCallback((commandCount) => {
        setPlayedThrough({ matchId: matchIdRef.current, commandCount });
    }, []);
    return { isShowingFinalMoment: isHolding && !isDone, onPlayedThrough };
}
