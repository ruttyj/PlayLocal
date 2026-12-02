// The table's React hooks: staging each batch of events for the flights, the clear bursts,
// the card cache flights draw from, sending commands, selection, and the turn-start signal.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { playCuesFor } from '@play/ui-kit';
import { errorMessage } from '@/api/http.js';
import { PLAYCOUNT_CUES } from './cues.js';
import { clearedPiles, splitAtClears } from './events.js';
import { buildableCardIds, movesBySource, nextSelection, targetsFor } from './targeting.js';

// How long the card that completes a pile takes to land before the pile flies off (F1 physical
// flight, about 320ms, plus its settle).
const CLEAR_AFTER_MS = 380;
// How long a cleared pile's burst shows.
const BURST_MS = 1300;

const NO_EVENTS = [];

// --- Events -------------------------------------------------------------------

/**
 * The events to fly now. A new batch is passed on in segments (events.js splitAtClears): the
 * card that completes a pile lands first, then the pile clears. Only a batch for a command
 * newer than any seen is played: the batch the table mounted with (a refresh or "See final
 * table") and an update delivered again must not re-run their move.
 */
export function useEventSegments(events, commandCount) {
    const playedCountRef = useRef(commandCount);
    const [current, setCurrent] = useState(NO_EVENTS);

    useEffect(() => {
        const isNewCommand = commandCount > playedCountRef.current;
        if (!isNewCommand || !events || events.length === 0) {
            return undefined;
        }
        playedCountRef.current = commandCount;

        const segments = splitAtClears(events);
        setCurrent(segments[0]);
        const timers = [];
        for (let index = 1; index < segments.length; index += 1) {
            timers.push(setTimeout(() => setCurrent(segments[index]), CLEAR_AFTER_MS * index));
        }
        return () => {
            for (const timer of timers) {
                clearTimeout(timer);
            }
        };
    }, [events, commandCount]);

    return current;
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

/** Plays PlayCount's own cue rows (cues.js) for each segment, so a clear sounds as it bursts. */
export function usePlayCountCues(segmentEvents, mySeat) {
    useEffect(() => {
        if (segmentEvents.length === 0) {
            return;
        }
        playCuesFor(segmentEvents, mySeat, PLAYCOUNT_CUES);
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

    return {
        selectedCardId,
        isSource: (cardId) => bySource.has(cardId),
        buildable,
        targets,
        tapCard,
        tapZone,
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

// --- Layout ---------------------------------------------------------------------

/** Whether a CSS media query matches, following changes. */
export function useMediaQuery(query) {
    const [matches, setMatches] = useState(() => readMediaQuery(query));

    useEffect(() => {
        if (typeof window === 'undefined' || !window.matchMedia) {
            return undefined;
        }
        const list = window.matchMedia(query);
        const update = () => setMatches(list.matches);
        update();
        list.addEventListener('change', update);
        return () => list.removeEventListener('change', update);
    }, [query]);

    return matches;
}

function readMediaQuery(query) {
    if (typeof window === 'undefined' || !window.matchMedia) {
        return false;
    }
    return window.matchMedia(query).matches;
}
