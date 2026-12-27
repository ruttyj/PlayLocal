// The table's input state (G1 + C2): what is selected, which places glow, and what a tap does.
// A tap on a glowing place goes to the selected card's move; a tap on a card that is the source
// of a move selects it; anything else falls back (inspect a card, open an opponent).
// A card can also be dragged onto a glowing place: picking it up selects it, and the drop is a
// tap on the place it lands on.
// A finished move is sent at once, waits on the confirm bar (moves aimed at other players), or
// opens the picks sheet (Rent Hikes to add).
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { errorMessage } from '@/api/http.js';
import {
    NO_SELECTION,
    isSelectionLive,
    nextStep,
    selectSource,
    sourceKeys,
    tapTarget,
    toggleSource,
} from './model/targeting.js';
import { needsConfirm } from './model/words.js';

/**
 * The command as the server takes it. legalMoves commands carry the player's playerId (dispatch
 * needs it), but the server refuses a command that names one: it sets the sender's seat itself.
 */
export function commandForServer(command) {
    const { playerId, ...rest } = command;
    return rest;
}

/**
 * send(command) -> true when the server took it; a refusal shows as a toast.
 * sentCount: how many commands this device has sent.
 */
export function useCommandSender(sendCommand) {
    const [isSending, setIsSending] = useState(false);
    const [sentCount, setSentCount] = useState(0);

    async function send(command) {
        setIsSending(true);
        setSentCount((count) => count + 1);
        try {
            await sendCommand(commandForServer(command));
            return true;
        } catch (error) {
            toast.error(errorMessage(error));
            return false;
        } finally {
            setIsSending(false);
        }
    }

    return { send, isSending, sentCount };
}

function hasPicksToMake(move) {
    return (move.picks ?? []).some((pick) => pick.max > 0);
}

// A move kept on the confirm bar or in the picks sheet is only good while the server still
// offers it: a new update (another player's answer) can take it away.
function stillOffered(moves, move) {
    if (!move) {
        return null;
    }
    const wanted = JSON.stringify(move.command);
    const isOffered = moves.some((candidate) => JSON.stringify(candidate.command) === wanted);
    if (!isOffered) {
        return null;
    }
    return move;
}

/**
 * moves: this seat's legalMoves; ctx: the words context; send: from useCommandSender.
 * Returns the selection state and the tap handlers the table's pieces call.
 */
export function useTableInput({ moves, ctx, send }) {
    const [selection, setSelection] = useState(NO_SELECTION);
    const [confirmMove, setConfirmMove] = useState(null);
    const [picksMove, setPicksMove] = useState(null);
    const [inspected, setInspected] = useState(null);

    const sources = useMemo(() => sourceKeys(moves), [moves]);
    let live = selection;
    if (!isSelectionLive(moves, selection)) {
        live = NO_SELECTION;
    }
    const step = nextStep(moves, live);
    const confirming = stillOffered(moves, confirmMove);
    const picking = stillOffered(moves, picksMove);

    function clear() {
        setSelection(NO_SELECTION);
        setConfirmMove(null);
        setPicksMove(null);
    }

    async function sendMove(command) {
        const isSent = await send(command);
        if (isSent) {
            clear();
        }
        return isSent;
    }

    function finish(move) {
        if (hasPicksToMake(move)) {
            setPicksMove(move);
            return;
        }
        if (needsConfirm(ctx, move)) {
            setConfirmMove(move);
            return;
        }
        sendMove(move.command);
    }

    function selectTarget(key) {
        const result = tapTarget(moves, live, key);
        setSelection(result.selection);
        if (result.kind === 'move') {
            finish(result.move);
        }
    }

    /** A tap on the place or card `key`; `fallback` runs when it is neither target nor source. */
    function tap(key, fallback) {
        if (confirming || picking) {
            return;
        }
        if (step.targetKeys.has(key)) {
            selectTarget(key);
            return;
        }
        if (sources.has(key)) {
            setSelection(toggleSource(live, key));
            return;
        }
        if (fallback) {
            fallback();
            return;
        }
        setSelection(NO_SELECTION);
    }

    /** Whether the card `key` can be picked up and dragged now. */
    function canDrag(key) {
        return sources.has(key) && !confirming && !picking;
    }

    /** A drag began on the card `key`: select it (a drag never deselects) so its places glow. */
    function pickUp(key) {
        if (canDrag(key)) {
            setSelection(selectSource(key));
        }
    }

    /**
     * The dragged card was released over `key` (null: not over a glowing place). It goes where a
     * tap on that place would send it; a move with more places to tap carries on from there.
     */
    function dropOn(key) {
        if (key !== null && step.targetKeys.has(key)) {
            selectTarget(key);
            return;
        }
        setSelection(NO_SELECTION);
    }

    /**
     * { selected, chosen, targetable, isSource } for one key, for drawing it. chosen marks the
     * places already tapped for the selected card (Swap's first card, rent's district).
     */
    function stateOf(key) {
        return {
            selected: live.sourceKey === key,
            chosen: live.path.includes(key),
            targetable: step.targetKeys.has(key),
            isSource: sources.has(key),
        };
    }

    return {
        selection: live,
        step,
        hasSelection: live.sourceKey !== null,
        confirming,
        picking,
        inspected,
        tap,
        canDrag,
        pickUp,
        dropOn,
        stateOf,
        finish,
        sendMove,
        clear,
        inspect: setInspected,
    };
}
