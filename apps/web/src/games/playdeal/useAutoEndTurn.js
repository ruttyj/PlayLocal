// Ending the turn by itself once the viewer's plays run out, as the original PlayDeal did: the
// end-turn sound plays and, with auto-end on, the turn ends a moment later. The choice is the
// small toggle on the end-turn button, saved per device.
import { useEffect, useRef, useState } from 'react';
import { playFeedbackSound } from '@play/ui-kit';
import { Sound } from './cues.js';

const STORAGE_KEY = 'playdeal.autoEndTurn';

// The original's pause between the last play landing and the turn ending, long enough to see
// the play happen.
export const AUTO_END_DELAY_MS = 700;

// --- The saved choice -----------------------------------------------------------

// localStorage can be missing or throw (private windows, blocked storage); auto-end is on then,
// as it was by default in the original.
function readStoredChoice() {
    try {
        return globalThis.localStorage?.getItem(STORAGE_KEY) !== 'off';
    } catch {
        return true;
    }
}

function writeStoredChoice(isOn) {
    try {
        globalThis.localStorage?.setItem(STORAGE_KEY, isOn ? 'on' : 'off');
    } catch {
        // Not saved; the choice still holds for this page.
    }
}

/** [isOn, toggle] for auto-end, kept in localStorage. */
export function useAutoEndChoice() {
    const [isOn, setIsOn] = useState(readStoredChoice);

    function toggle() {
        const next = !isOn;
        writeStoredChoice(next);
        setIsOn(next);
    }

    return [isOn, toggle];
}

// --- Ending the turn ------------------------------------------------------------

/** Whether it is the viewer's turn, in the action phase, with every play used. */
export function isOutOfPlays(turn, viewerId) {
    return turn?.playerId === viewerId
        && turn.phase === 'action'
        && turn.playsLeft === 0;
}

function useEndTurnSound(outOfPlays) {
    useEffect(() => {
        if (!outOfPlays) {
            return undefined;
        }
        const timer = setTimeout(() => playFeedbackSound(Sound.END_TURN), AUTO_END_DELAY_MS);
        return () => clearTimeout(timer);
    }, [outOfPlays]);
}

/**
 * Plays the end-turn sound when the viewer runs out of plays and, if `isOn`, sends endTurnMove
 * after AUTO_END_DELAY_MS. A card being selected (a wild to flip, a property to move: those
 * still need no play) holds the turn open, and the wait starts again once it is put back.
 * When the viewer has the match open on two devices, the one that made the last play ends the
 * turn: the other can't see a card selected there, or auto-end switched off.
 *
 * options: { turn (turnInfo), viewerId, endTurnMove (legal move or null), isOn, isHolding,
 * isSending, sentCount, sendMove(command) }
 */
export function useAutoEndTurn({ turn, viewerId, endTurnMove, isOn, isHolding, isSending, sentCount, sendMove }) {
    const outOfPlays = isOutOfPlays(turn, viewerId);
    useEndTurnSound(outOfPlays);

    // The commands sent from here when there was last a play left, or null when this page opened
    // after that. No more of them once the plays run out: the last play was made elsewhere.
    const sentBeforeLastPlayRef = useRef(null);
    if (turn?.playsLeft > 0 && !isSending) {
        sentBeforeLastPlayRef.current = sentCount;
    }
    const isLastPlayElsewhere = sentCount === sentBeforeLastPlayRef.current;

    // The latest move and sender, so a new update with the same facts doesn't restart the wait.
    const latestRef = useRef({ endTurnMove, sendMove });
    latestRef.current = { endTurnMove, sendMove };

    const canEnd = Boolean(endTurnMove);
    const shouldEnd = isOn && outOfPlays && !isLastPlayElsewhere && canEnd && !isHolding && !isSending;
    useEffect(() => {
        if (!shouldEnd) {
            return undefined;
        }
        const timer = setTimeout(() => {
            const { endTurnMove: move, sendMove: send } = latestRef.current;
            if (move) {
                send(move.command);
            }
        }, AUTO_END_DELAY_MS);
        return () => clearTimeout(timer);
    }, [shouldEnd]);
}
