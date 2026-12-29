// The table's React hooks: staging each batch of events for the flights, the clear bursts,
// the card cache flights draw from, sending commands, selection, and the turn-start signal.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { SHELL_CUES, playCuesFor, playFeedbackSound, usePlaybackQueue, useZoneTransitions } from '@play/ui-kit';
import { errorMessage } from '@/api/http.js';
import { PLAYSKIP_CUES } from './cues.js';
import { clearedPiles, isDraw, splitAtClears } from './events.js';
import { withCallout, withoutKind } from './callouts.js';
import { NO_STOCK_RUN, isMilestone, isStreak, stockRunAfter } from './moments.js';
import { lowStockAlerts } from './stockPile.js';
import { countOf, stockZoneId } from './tableModel.js';
import { buildableCardIds, nextSelection, sameMove, targetsFor } from './targeting.js';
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
const NO_PLAYS = [];

// --- Events -------------------------------------------------------------------

/** Whether the event is the viewer's own play, whose card the table moved before the server's answer. */
function isEventOf(play, event) {
    return event.cardId === play.source.cardId && event.to === play.targets[0].zoneId;
}

function planSegments(match, onTheirWay) {
    const segments = splitAtClears(match.events);
    const steps = segments.map((events, index) => {
        const ownPlay = onTheirWay.find((play) => events.some((event) => isEventOf(play, event)));
        return {
            events: ownPlay ? events.filter((event) => !isEventOf(ownPlay, event)) : events,
            landsAt: ownPlay?.landsAt ?? 0,
            endsTheGame: Boolean(match.outcome) && index === segments.length - 1,
        };
    });
    // Nothing is left of a dropped card's step, and a pile it completes clears at once.
    return steps.filter((step) => step.events.length > 0 || segmentHold(step) > 0);
}

function segmentHold({ events, landsAt, endsTheGame }) {
    if (endsTheGame) {
        return FINAL_MOVE_MS;
    }
    // Nothing has to land after, say, an answer to a request: five of them mustn't hold up the undo.
    const movesCards = events.some((event) => event.type === 'cardMoved');
    if (movesCards) {
        return CLEAR_AFTER_MS;
    }
    // The viewer's own card may still be flying to the pile that clears next.
    return Math.max(0, landsAt - Date.now());
}

/**
 * The events to fly now, played through ui-kit's playback queue. A new batch is played in
 * segments (events.js splitAtClears): the card that completes a pile lands first, then the pile
 * clears. Only a batch for a command newer than any seen is played: the batch the table mounted
 * with (a refresh or "See final table") and an update delivered again must not re-run their move.
 * onPlayedThrough: the shell's (see the Table contract). onTheirWay: the viewer's own plays
 * (useCommandSender), which the table shows already, so their cards don't fly again.
 */
export function useEventSegments(match, onPlayedThrough, onTheirWay = NO_PLAYS) {
    const playback = usePlaybackQueue(match, {
        planSteps: (update) => planSegments(update, onTheirWay),
        holdFor: segmentHold,
        onPlayedThrough,
    });
    return playback.current?.events ?? NO_EVENTS;
}

/**
 * Flies the cards of a segment, and the one the viewer tapped to its place (useTargeting's tapFlight).
 * Cards drawn into a hand fly beside the others: after the twelve of a cleared pile they would arrive a
 * second later, and the viewer can't play them before that. Returns a Set of the card ids flying now.
 */
export function useFlights(segmentEvents, tapFlight, options) {
    const draws = useMemo(() => segmentEvents.filter(isDraw), [segmentEvents]);
    const others = useMemo(() => segmentEvents.filter((event) => !isDraw(event)), [segmentEvents]);
    useZoneTransitions(others, options);
    useZoneTransitions(draws, options);
    const { inFlight } = useZoneTransitions(tapFlight, options);

    const [launched, setLaunched] = useState(tapFlight);
    useEffect(() => {
        setLaunched(tapFlight);
    }, [tapFlight]);
    if (launched === tapFlight) {
        return inFlight;
    }
    // The tapped card takes off right after this redraw, and mustn't show where it lands before that.
    return new Set([...inFlight, tapFlight[0].cardId]);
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
 * Sends the viewer's commands, one at a time. A refusal shows the server's reason as a toast (the
 * shell's sendCommand already plays the "refused" cue). Returns:
 *   send(command)  a button's command -> Promise<boolean>, whether the server took it
 *   play(move)     a card played. While others are on their way it waits for them, and is then sent only
 *                  if the server's legalMoves still have it
 *   onTheirWay     the moves played and not answered yet, oldest first. Each was made on top of the ones
 *                  before, so when one fails they are all dropped
 *   isSending      whether an answer is still to come
 * onGoneBack(move): called for a card that waited and can't be played any more.
 */
export function useCommandSender(sendCommand, { legalMoves, onGoneBack }) {
    const [isSending, setIsSending] = useState(false);
    const [onTheirWay, setOnTheirWay] = useState(NO_PLAYS);
    // The same plays, and the latest options, for sendPlays: it carries on between redraws.
    const playsRef = useRef(NO_PLAYS);
    const optionsRef = useRef(null);
    optionsRef.current = { legalMoves, onGoneBack };

    // Nothing that still waits is sent from a table that is gone.
    useEffect(() => () => {
        playsRef.current = NO_PLAYS;
    }, []);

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

    function setPlays(plays) {
        playsRef.current = plays;
        setOnTheirWay(plays);
    }

    async function sendPlay(play) {
        // The server sends the new match before its answer, so these are the moves after the play before.
        const move = sameMove(optionsRef.current.legalMoves, play);
        if (move === null) {
            optionsRef.current.onGoneBack(play);
            return false;
        }
        return send(move.command);
    }

    async function sendPlays() {
        while (playsRef.current.length > 0) {
            const isAccepted = await sendPlay(playsRef.current[0]);
            setPlays(isAccepted ? playsRef.current.slice(1) : NO_PLAYS);
        }
    }

    function play(move) {
        playFeedbackSound(SHELL_CUES.cardMoved.sound);
        const isFirst = playsRef.current.length === 0;
        setPlays([...playsRef.current, move]);
        if (isFirst) {
            sendPlays();
        }
    }

    return { send, play, onTheirWay, isSending };
}

// --- Swap -----------------------------------------------------------------------

const NO_CARDS = [];

/**
 * The hand cards picked for the open Swap (`move`, the finishSwap move, or null): { cardIds, toggle(cardId) }.
 * They stay on this screen until they are sent, and are forgotten once that Swap is over.
 */
export function useSwapChoice(move) {
    const swapCardId = move?.command.swapCardId ?? null;
    const [cardIds, setCardIds] = useState(NO_CARDS);

    useEffect(() => {
        setCardIds(NO_CARDS);
    }, [swapCardId]);

    function toggle(cardId) {
        if (cardIds.includes(cardId)) {
            setCardIds(cardIds.filter((id) => id !== cardId));
        } else {
            setCardIds([...cardIds, cardId]);
        }
    }

    return { cardIds, toggle };
}

// --- Selection ----------------------------------------------------------------

/**
 * G1 selection over the moves on offer (Map cardId -> moves, targeting.js). Returns:
 *   selectedCardId   null when nothing is selected
 *   isSource(id)     whether tapping the card selects it
 *   buildable        Set of card ids that can go onto a build pile
 *   targets          Map place -> move for the selected card (targetsFor)
 *   tapCard(id), tapPlace(place), clear()
 *   pickUp(id), dropOn(place | null)   the same, by dragging a card onto a pile
 *   tapFlight        the event to fly for the last card tapped to its place: a dropped one is there already
 * play(move) is called with the move chosen. While isLocked nothing can be. A selection that is no
 * longer on offer is dropped.
 */
export function useTargeting(bySource, play, isLocked) {
    const [selected, setSelected] = useState(null);
    const [tapFlight, setTapFlight] = useState(NO_EVENTS);
    const selectedCardId = bySource.has(selected) ? selected : null;
    const targets = useMemo(() => targetsFor(bySource, selectedCardId), [bySource, selectedCardId]);
    const buildable = useMemo(() => buildableCardIds(bySource), [bySource]);

    function tapCard(cardId) {
        if (isLocked) {
            return;
        }
        setSelected(nextSelection(selectedCardId, cardId, bySource));
    }

    function tapPlace(place) {
        const move = targets.get(place);
        if (!move || isLocked) {
            return;
        }
        const { cardId, zoneId } = move.source;
        setSelected(null);
        setTapFlight([{ type: 'cardMoved', cardId, from: zoneId, to: move.targets[0].zoneId }]);
        play({ ...move, landsAt: Date.now() + CLEAR_AFTER_MS });
    }

    /** A drag began on the card: select it (not toggle) so its places glow. */
    function pickUp(cardId) {
        if (isLocked || !bySource.has(cardId)) {
            return;
        }
        setSelected(cardId);
    }

    /** The dragged card was released over this place (null: not over a glowing pile). */
    function dropOn(place) {
        const move = targets.get(place);
        setSelected(null);
        if (move && !isLocked) {
            play(move);
        }
    }

    return {
        selectedCardId,
        isSource: (cardId) => bySource.has(cardId),
        buildable,
        targets,
        tapFlight,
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
export function useWideLayout(opponentCount, discardPiles, hasActionPile) {
    const [size, setSize] = useState(readWindowSize);

    useEffect(() => {
        const update = () => setSize(readWindowSize());
        window.addEventListener('resize', update);
        return () => window.removeEventListener('resize', update);
    }, []);

    return useMemo(
        () => wideLayout({ ...size, opponentCount, discardPiles, hasActionPile }),
        [size, opponentCount, discardPiles, hasActionPile],
    );
}
