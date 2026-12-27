// The table's React hooks: staging each batch of events for the flights, the clear bursts,
// the card cache flights draw from, sending commands, selection, and the turn-start signal.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { playCuesFor, usePlaybackQueue } from '@play/ui-kit';
import { errorMessage } from '@/api/http.js';
import { PLAYSKIP_CUES } from './cues.js';
import { clearedPiles, splitAtClears } from './events.js';
import { withCallout, withoutKind } from './callouts.js';
import { NO_STOCK_RUN, isMilestone, isStreak, stockRunAfter } from './moments.js';
import { lowStockAlerts } from './stockPile.js';
import { countOf, stockZoneId } from './tableModel.js';
import { buildableCardIds, movesBySource, nextSelection, targetsFor } from './targeting.js';
import { wideLayout } from './wideLayout.js';

// How long the card that completes a pile takes to land before the pile flies off (F1 physical
// flight, about 320ms, plus its settle).
const CLEAR_AFTER_MS = 380;
// How long the move that ends the game stays on the table before the shell may show the results:
// long enough to see the last card land and read the outcome banner.
const FINAL_MOVE_MS = 1500;
// How long a cleared pile's burst shows.
const BURST_MS = 1300;
// The pause between two callouts, for the first to fade out.
const CALLOUT_GAP_MS = 220;
// How long a player may do nothing in their turn before they are told again, and then how often.
const FIRST_NUDGE_MS = 20_000;
const NEXT_NUDGE_MS = 40_000;
const TURN_TITLE = 'Your turn!';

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
    // Nothing has to land after, say, an answer to a request: five of them mustn't hold up the undo.
    const movesCards = step.events.some((event) => event.type === 'cardMoved');
    return movesCards ? CLEAR_AFTER_MS : 0;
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
    const timersRef = useRef(new Set());

    useEffect(() => {
        const timers = timersRef.current;
        return () => {
            for (const timer of timers) {
                clearTimeout(timer);
            }
        };
    }, []);

    useEffect(() => {
        const piles = clearedPiles(segmentEvents);
        if (piles.length === 0) {
            return;
        }

        const key = Date.now();
        setBursts((existing) => withBursts(existing, piles, key));
        // Not cancelled when the segment changes: a segment is shorter than its burst, and a burst
        // that is never removed plays again whenever its pile is redrawn.
        const timer = setTimeout(() => {
            timersRef.current.delete(timer);
            setBursts((existing) => withoutBursts(existing, piles, key));
        }, BURST_MS);
        timersRef.current.add(timer);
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
    // A play asked back may have completed its pile, and gone into the deck before anyone saw it.
    const askedBack = view?.undoRequest?.card;
    if (askedBack) {
        seenRef.current.set(askedBack.id, askedBack);
    }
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
 *   targets          Map place -> move for the selected card (targetsFor)
 *   tapCard(id), tapPlace(place), clear()
 *   pickUp(id), dropOn(place | null)   the same, by dragging a card onto a pile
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

    function tapPlace(place) {
        const move = targets.get(place);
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

    /** The dragged card was released over this place (null: not over a glowing pile). */
    function dropOn(place) {
        if (place !== null && targets.has(place)) {
            tapPlace(place);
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
        tapPlace,
        pickUp,
        dropOn,
        clear: () => setSelected(null),
    };
}

// --- Turn -----------------------------------------------------------------------

/**
 * A number that goes up each time the viewer's turn starts (moves appear), for a one-off effect.
 * Mounting mid-turn (a refresh) doesn't count, but opening a new match with the first turn does.
 */
export function useTurnStartCount(isMyTurn, isNewMatch) {
    const [count, setCount] = useState(() => (isMyTurn && isNewMatch ? 1 : 0));
    const wasMyTurnRef = useRef(isMyTurn);

    useEffect(() => {
        if (isMyTurn && !wasMyTurnRef.current) {
            setCount((previous) => previous + 1);
        }
        wasMyTurnRef.current = isMyTurn;
    }, [isMyTurn]);

    return count;
}

/** Whether the viewer has made a move in the turn they are in. */
export function useHasMoved(isMyTurn, commandCount) {
    const [startedAt, setStartedAt] = useState(isMyTurn ? commandCount : null);

    useEffect(() => {
        setStartedAt(isMyTurn ? commandCount : null);
        // Where the turn starts, not every command in it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isMyTurn]);

    return isMyTurn && startedAt !== null && commandCount > startedAt;
}

/**
 * Calls onNudge when the viewer has done nothing for a while, and again every so often until they
 * do. isWaiting: the table waits for them; activity: a value that changes with anything they do.
 */
export function useTurnNudge(isWaiting, activity, onNudge) {
    const onNudgeRef = useRef(onNudge);
    onNudgeRef.current = onNudge;

    useEffect(() => {
        if (!isWaiting) {
            return undefined;
        }
        let timer = null;
        const nudge = () => {
            onNudgeRef.current();
            timer = setTimeout(nudge, NEXT_NUDGE_MS);
        };
        timer = setTimeout(nudge, FIRST_NUDGE_MS);
        return () => clearTimeout(timer);
    }, [isWaiting, activity]);
}

/** Says it is the viewer's turn in the browser tab, for a player looking at another one. */
export function useTurnTitle(isMyTurn) {
    useEffect(() => {
        if (!isMyTurn) {
            return undefined;
        }
        const usualTitle = document.title;
        document.title = TURN_TITLE;
        return () => {
            document.title = usualTitle;
        };
    }, [isMyTurn]);
}

// --- Callouts -------------------------------------------------------------------

/**
 * The big callouts, one at a time (callouts.js). Returns:
 *   moment        the ui-kit FullScreenMoment to show now, or null
 *   add(callout)  shows it, after the ones already waiting
 *   drop(kind)    takes away the callouts of a kind that no longer applies
 */
export function useCallouts() {
    const [queue, setQueue] = useState([]);
    const [isLeaving, setIsLeaving] = useState(false);
    const current = queue[0] ?? null;

    useEffect(() => {
        if (!current) {
            return undefined;
        }
        const leaveTimer = setTimeout(() => setIsLeaving(true), current.holdMs);
        const nextTimer = setTimeout(() => {
            setIsLeaving(false);
            setQueue((existing) => existing.filter((callout) => callout !== current));
        }, current.holdMs + CALLOUT_GAP_MS);
        return () => {
            clearTimeout(leaveTimer);
            clearTimeout(nextTimer);
            setIsLeaving(false);
        };
    }, [current]);

    const add = useCallback((callout) => setQueue((existing) => withCallout(existing, callout)), []);
    const drop = useCallback((kind) => setQueue((existing) => withoutKind(existing, kind)), []);
    return { moment: isLeaving ? null : current?.moment ?? null, add, drop };
}

// --- Streaks and low stocks -----------------------------------------------------

/**
 * The stock cards played this turn: { seat, count } (moments.js), NO_STOCK_RUN when nobody has
 * played one. onMilestone(run) is called when a run is long enough for the big badge.
 * Counted from the updates rather than the played segments, which are skipped when the table
 * falls behind.
 */
export function useStreak(match, mySeat, onMilestone) {
    const [run, setRun] = useState(NO_STOCK_RUN);
    const runRef = useRef(NO_STOCK_RUN);
    const seenCountRef = useRef(match.commandCount);
    const onMilestoneRef = useRef(onMilestone);
    onMilestoneRef.current = onMilestone;

    useEffect(() => {
        const seenCount = seenCountRef.current;
        if (match.commandCount <= seenCount) {
            return;
        }
        seenCountRef.current = match.commandCount;

        // Updates were missed (a reconnect), perhaps with a turn change in them: count afresh.
        const missedUpdates = match.commandCount > seenCount + 1;
        const before = missedUpdates ? NO_STOCK_RUN : runRef.current;
        const after = stockRunAfter(before, match.events);
        runRef.current = after;
        setRun(after);

        const hasGrown = after !== before;
        const isOver = Boolean(match.outcome);
        if (!hasGrown || !isStreak(after) || isOver) {
            return;
        }
        if (isMilestone(after)) {
            onMilestoneRef.current(after);
        }
        playCuesFor([{ type: 'stockStreak', playerId: after.seat, count: after.count }], mySeat, PLAYSKIP_CUES);
    }, [match, mySeat]);

    return run;
}

function stockCounts(view) {
    const counts = {};
    for (const seat of view.players ?? []) {
        counts[seat] = countOf(view, stockZoneId(seat));
    }
    return counts;
}

/**
 * Calls onLow({ seat, count }) when a stock pile runs low or down to its last card. Compared with
 * the counts last seen, so a refresh, a repeated update or a match dealt few cards says nothing.
 */
export function useLowStock(match, mySeat, onLow) {
    const countsRef = useRef(null);
    const onLowRef = useRef(onLow);
    onLowRef.current = onLow;

    useEffect(() => {
        const after = stockCounts(match.view);
        const before = countsRef.current ?? after;
        countsRef.current = after;
        if (match.outcome) {
            return;
        }
        for (const alert of lowStockAlerts(before, after)) {
            onLowRef.current(alert);
            playCuesFor([{ type: 'stockLow', playerId: alert.seat, count: alert.count }], mySeat, PLAYSKIP_CUES);
        }
    }, [match, mySeat]);
}

// --- Layout ---------------------------------------------------------------------

// Not window.innerWidth: on touch devices that grows with content wider than the screen, so cards
// sized for a bigger window would keep themselves too big after it shrinks.
function readWindowSize() {
    const { clientWidth, clientHeight } = document.documentElement;
    return { width: clientWidth, height: clientHeight };
}

/** The desktop layout's card widths (wideLayout.js), following the window, or null on small ones. */
export function useWideLayout(opponentCount, discardPiles) {
    const [size, setSize] = useState(readWindowSize);

    useEffect(() => {
        const update = () => setSize(readWindowSize());
        window.addEventListener('resize', update);
        return () => window.removeEventListener('resize', update);
    }, []);

    return useMemo(() => wideLayout({ ...size, opponentCount, discardPiles }), [size, opponentCount, discardPiles]);
}
