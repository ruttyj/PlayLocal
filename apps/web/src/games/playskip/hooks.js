// The table's React hooks: staging each batch of events for the flights, the clear bursts,
// the card cache flights draw from, sending commands, selection, and the turn-start signal.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { playCuesFor, usePlaybackQueue } from '@play/ui-kit';
import { errorMessage } from '@/api/http.js';
import { PLAYSKIP_CUES } from './cues.js';
import { clearedPiles, splitAtClears } from './events.js';
import { buildableCardIds, movesBySource, nextSelection, targetsFor } from './targeting.js';

// How long the card that completes a pile takes to land before the pile flies off (F1 physical
// flight, about 320ms, plus its settle).
const CLEAR_AFTER_MS = 380;
// How long the move that ends the game stays on the table before the shell may show the results:
// long enough to see the last card land and read the outcome banner.
const FINAL_MOVE_MS = 1500;
// How long a cleared pile's burst shows.
const BURST_MS = 1300;

const NO_EVENTS = [];

// --- Events -------------------------------------------------------------------

function planSegments(match) {
    const segments = splitAtClears(match.events);
    return segments.map((events, index) => ({
        events,
        endsTheGame: Boolean(match.outcome) && index === segments.length - 1,
    }));
}

function segmentHold(step) {
    if (step.endsTheGame) {
        return FINAL_MOVE_MS;
    }
    return CLEAR_AFTER_MS;
}

/**
 * The events to fly now, played through ui-kit's playback queue. A new batch is played in
 * segments (events.js splitAtClears): the card that completes a pile lands first, then the pile
 * clears. Only a batch for a command newer than any seen is played: the batch the table mounted
 * with (a refresh or "See final table") and an update delivered again must not re-run their move.
 * onPlayedThrough: the shell's (see the Table contract).
 */
export function useEventSegments(match, onPlayedThrough) {
    const playback = usePlaybackQueue(match, { planSteps: planSegments, holdFor: segmentHold, onPlayedThrough });
    return playback.current?.events ?? NO_EVENTS;
}

/** Map pileNumber -> burst key for the piles clearing in the current segment, while they show. */
export function useClearBursts(segmentEvents) {
    const [bursts, setBursts] = useState(() => new Map());

    useEffect(() => {
        const piles = clearedPiles(segmentEvents);
        if (piles.length === 0) {
            return undefined;
        }

        const key = Date.now();
        setBursts((existing) => withBursts(existing, piles, key));
        const timer = setTimeout(() => setBursts((existing) => withoutBursts(existing, piles, key)), BURST_MS);
        return () => clearTimeout(timer);
    }, [segmentEvents]);

    return bursts;
}

function withBursts(existing, piles, key) {
    const next = new Map(existing);
    for (const pileNumber of piles) {
        next.set(pileNumber, key);
    }
    return next;
}

// Removes only the bursts this timer started: a pile cleared again since keeps its new burst.
function withoutBursts(existing, piles, key) {
    const next = new Map(existing);
    for (const pileNumber of piles) {
        if (next.get(pileNumber) === key) {
            next.delete(pileNumber);
        }
    }
    return next;
}

/** Plays PlaySkip's own cue rows (cues.js) for each segment, so a clear sounds as it bursts. */
export function usePlaySkipCues(segmentEvents, mySeat) {
    useEffect(() => {
        if (segmentEvents.length === 0) {
            return;
        }
        playCuesFor(segmentEvents, mySeat, PLAYSKIP_CUES);
        // Once per segment; the seat doesn't change during a match.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [segmentEvents]);
}

// --- Cards --------------------------------------------------------------------

/**
 * Every card this viewer has seen, by id: { id, key, playedAs? } as last seen. Flights draw from
 * it, because a card flying into the deck (a cleared pile) is no longer in the view.
 */
export function useSeenCards(view) {
    const seenRef = useRef(new Map());
    for (const zone of Object.values(view?.zones ?? {})) {
        for (const card of zone.cards ?? []) {
            seenRef.current.set(card.id, card);
        }
        if (zone.top) {
            seenRef.current.set(zone.top.id, zone.top);
        }
    }
    return seenRef.current;
}

// --- Sending ------------------------------------------------------------------

/**
 * send(command) -> Promise<boolean>, for a legal move's command. A refusal shows the server's
 * reason as a toast (the shell's sendCommand already plays the "refused" cue). isSending is
 * true while a command is on its way.
 */
export function useCommandSender(sendCommand) {
    const [isSending, setIsSending] = useState(false);

    const send = useCallback(
        async (command) => {
            setIsSending(true);
            try {
                await sendCommand(command);
                return true;
            } catch (error) {
                toast.error(errorMessage(error));
                return false;
            } finally {
                setIsSending(false);
            }
        },
        [sendCommand],
    );

    return { send, isSending };
}

// --- Selection ----------------------------------------------------------------

/**
 * G1 selection over legalMoves. Returns:
 *   selectedCardId   null when nothing is selected
 *   isSource(id)     whether tapping the card selects it
 *   buildable        Set of card ids that can go onto a build pile
 *   targets          Map zoneId -> move for the selected card
 *   tapCard(id), tapZone(zoneId), clear()
 *   pickUp(id), dropOn(zoneId | null)   the same, by dragging a card onto a pile
 * A selection that the new legalMoves no longer offer is dropped.
 */
export function useTargeting(legalMoves, send, isBusy) {
    const [selected, setSelected] = useState(null);
    const bySource = useMemo(() => movesBySource(legalMoves), [legalMoves]);
    const selectedCardId = bySource.has(selected) ? selected : null;
    const targets = useMemo(() => targetsFor(bySource, selectedCardId), [bySource, selectedCardId]);
    const buildable = useMemo(() => buildableCardIds(bySource), [bySource]);

    function tapCard(cardId) {
        if (isBusy) {
            return;
        }
        setSelected(nextSelection(selectedCardId, cardId, bySource));
    }

    function tapZone(zoneId) {
        const move = targets.get(zoneId);
        if (!move || isBusy) {
            return;
        }
        setSelected(null);
        send(move.command);
    }

    /** A drag began on the card: select it (not toggle) so its places glow. */
    function pickUp(cardId) {
        if (isBusy || !bySource.has(cardId)) {
            return;
        }
        setSelected(cardId);
    }

    /** The dragged card was released over zoneId (null: not over a glowing pile). */
    function dropOn(zoneId) {
        if (zoneId !== null && targets.has(zoneId)) {
            tapZone(zoneId);
            return;
        }
        setSelected(null);
    }

    return {
        selectedCardId,
        isSource: (cardId) => bySource.has(cardId),
        buildable,
        targets,
        tapCard,
        tapZone,
        pickUp,
        dropOn,
        clear: () => setSelected(null),
    };
}

// --- Turn -----------------------------------------------------------------------

/** A number that goes up each time the viewer's turn starts (moves appear), for a one-off glow. */
export function useTurnStartCount(isMyTurn) {
    const [count, setCount] = useState(0);
    const wasMyTurnRef = useRef(isMyTurn);

    useEffect(() => {
        if (isMyTurn && !wasMyTurnRef.current) {
            setCount((previous) => previous + 1);
        }
        wasMyTurnRef.current = isMyTurn;
    }, [isMyTurn]);

    return count;
}
