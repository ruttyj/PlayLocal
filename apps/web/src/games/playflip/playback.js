// Playing a MatchUpdate's events back one beat at a time. The view arrives already moved on (a
// hit that busts, or a Triple Draw of three cards, is one update), so the table plays the events
// as a queue of steps: each draw flies in on its own beat, a bust or a Lucky Seven gets its
// moment, and the round summary waits for the player. Until a step has played, the cards it
// brings stay hidden and the players it changes keep showing how they were (F1's "update the
// view after landing", done locally for PlayFlip).
//
// Pure: planSteps turns events into steps, and the playback functions are a reducer
// (state in, new state out). usePlayback.js runs it on timers.
//
// A step: {
//   seq            set when queued; increasing across batches
//   kind           'draw' | 'deal' | 'event' | 'roundEnd' | 'roundStart'
//   events         the events in this beat
//   flightEvents   its cardMoved events worth flying (not the end-of-round sweep or a reshuffle)
//   arrivingCardIds  cards it brings into a line (hidden until it lands)
//   playerIds      players whose line, status or score it changes
//   moment         the headline event of the beat, or null
//   tripleDraw     { playerId, index, of } when the draw is part of a Triple Draw, else null
//   summary        the round summary (roundEnd steps), from model.roundSummaryFrom
//   finishedRound  { round, dealerId, lines: { playerId: [{ id, key }] } } (roundEnd steps): the
//                  round as it ended, drawn until this step has played (see finishingRound)
// }

import { isSweepMove } from './model.js';

// How long each kind of beat holds before the next one plays (ms).
const HOLD_MS = {
    draw: 560,
    tripleDraw: 860,
    deal: 300,
    event: 420,
    roundStart: 120,
    roundEnd: 0,
};

// Extra time a beat holds for its moment to land (ms).
const MOMENT_MS = {
    luckySeven: 2300,
    playerBusted: 1250,
    lifelineUsed: 950,
    playerLockedIn: 950,
    tripleDrawStarted: 950,
    lifelineGiven: 800,
    lifelineDiscarded: 700,
    discardReshuffled: 700,
    deckExhausted: 900,
};

// Under reduced motion nothing travels, so beats only need long enough to read.
const REDUCED_HOLD_MS = 160;
const REDUCED_MOMENT_MS = 900;

// When a card has finished its flight and shows in its line (ms after the step starts).
export const LAND_MS = 380;

// More queued steps than this (a tab that was in the background, a burst of moves) and the
// queue is skipped to the end rather than replayed.
const MAX_BACKLOG = 30;

// The headline of a beat, most important first.
const MOMENT_PRIORITY = [
    'luckySeven',
    'playerBusted',
    'lifelineUsed',
    'playerLockedIn',
    'tripleDrawStarted',
    'lifelineGiven',
    'lifelineDiscarded',
    'deckExhausted',
    'discardReshuffled',
    'playerStayed',
    'choiceOpened',
];

const TRIPLE_DRAW_CARDS = 3;

// --- Planning steps -----------------------------------------------------------------

function isDraw(event) {
    return event.type === 'cardMoved' && event.from === 'deck' && typeof event.to === 'string' && event.to.startsWith('line:');
}

function playerOfZone(zoneId) {
    return Number(zoneId.slice('line:'.length));
}

// The run of line -> discard moves just before a roundScored: the table being cleared.
function sweepIndexes(events) {
    const indexes = new Set();
    for (let index = 0; index < events.length; index += 1) {
        if (events[index].type !== 'roundScored') {
            continue;
        }
        let back = index - 1;
        while (back >= 0 && isSweepMove(events[back])) {
            indexes.add(back);
            back -= 1;
        }
    }
    return indexes;
}

function newStep(kind) {
    return { kind, events: [], flightEvents: [], arrivingCardIds: [], playerIds: [], moment: null, tripleDraw: null, summary: null, finishedRound: null };
}

function addPlayer(step, playerId) {
    if (playerId !== undefined && playerId !== null && !step.playerIds.includes(playerId)) {
        step.playerIds.push(playerId);
    }
}

// The players a game event changes: its subject, and both ends of a Lifeline handed over.
function addEventPlayers(step, event) {
    addPlayer(step, event.playerId);
    addPlayer(step, event.toPlayerId);
    addPlayer(step, event.fromPlayerId);
}

function pickMoment(events) {
    for (const type of MOMENT_PRIORITY) {
        const event = events.find((candidate) => candidate.type === type);
        if (event) {
            return event;
        }
    }
    return null;
}

// A game event that begins a new beat rather than joining the one before: a stay, the result
// of a choice.
const OPENS_A_STEP = new Set(['playerStayed', 'playerLockedIn', 'tripleDrawStarted']);

// A plan in progress: { steps, current, isDealing, tripleDraw, summary } where tripleDraw is
// { playerId, taken } while a Triple Draw's cards are being counted, else null.
function openStep(plan, kind) {
    plan.current = newStep(kind);
    plan.steps.push(plan.current);
    return plan.current;
}

// Numbers the draws of a Triple Draw 1..3 (a bust or a Lucky Seven stops the count early).
function tagTripleDraw(plan, step, drawnPlayerId) {
    const tripleDraw = plan.tripleDraw;
    if (!tripleDraw || tripleDraw.playerId !== drawnPlayerId) {
        return;
    }

    tripleDraw.taken += 1;
    step.tripleDraw = { playerId: drawnPlayerId, index: tripleDraw.taken, of: TRIPLE_DRAW_CARDS };
    if (tripleDraw.taken >= TRIPLE_DRAW_CARDS) {
        plan.tripleDraw = null;
    }
}

function addDraw(plan, event) {
    const drawnPlayerId = playerOfZone(event.to);
    const step = openStep(plan, plan.isDealing ? 'deal' : 'draw');
    step.events.push(event);
    step.flightEvents.push(event);
    step.arrivingCardIds.push(event.cardId);
    addPlayer(step, drawnPlayerId);
    tagTripleDraw(plan, step, drawnPlayerId);
}

function roundEndStep(plan) {
    if (plan.current?.kind === 'roundEnd') {
        return plan.current;
    }
    return openStep(plan, 'roundEnd');
}

// A Lifeline spent (the repeat and the Lifeline go to the discard pile), handed to another
// line, or the discard pile shuffled back into the deck (not flown: dozens of cards).
function addOtherMove(plan, event) {
    let step = plan.current;
    const isAfterADraw = step?.kind === 'draw' || step?.kind === 'deal';
    if (!step || isAfterADraw) {
        step = openStep(plan, 'event');
    }
    step.events.push(event);

    const isReshuffle = event.from === 'discard' && event.to === 'deck';
    if (!isReshuffle) {
        step.flightEvents.push(event);
    }
}

function addGameEvent(plan, event) {
    let step = plan.current;
    const startsFresh = !step
        || OPENS_A_STEP.has(event.type)
        || step.kind === 'roundEnd'
        || step.kind === 'roundStart';
    if (startsFresh) {
        step = openStep(plan, 'event');
    }
    step.events.push(event);
    addEventPlayers(step, event);

    if (event.type === 'tripleDrawStarted') {
        plan.tripleDraw = { playerId: event.playerId, taken: 0 };
    }
    const endsTripleDraw = event.type === 'playerBusted' || event.type === 'luckySeven';
    if (endsTripleDraw && plan.tripleDraw?.playerId === event.playerId) {
        plan.tripleDraw = null;
    }
}

function addEvent(plan, event, isSweep) {
    if (isDraw(event)) {
        addDraw(plan, event);
        return;
    }
    if (isSweep) {
        roundEndStep(plan).events.push(event);
        return;
    }
    if (event.type === 'cardMoved') {
        addOtherMove(plan, event);
        return;
    }

    // The deal is the run of draws straight after roundStarted; any game event ends it (a Lock
    // In dealt to someone, say), and the draws after that are ordinary beats.
    if (event.type === 'roundStarted') {
        plan.isDealing = true;
        openStep(plan, 'roundStart').events.push(event);
        return;
    }
    plan.isDealing = false;

    if (event.type === 'roundScored' || event.type === 'matchOver') {
        const step = roundEndStep(plan);
        step.events.push(event);
        step.summary = plan.summary;
        step.finishedRound = plan.finishedRound;
        return;
    }
    addGameEvent(plan, event);
}

/**
 * Splits one batch of events into beats. `summary` (optional) is attached to the round-end step.
 * phaseChanged events carry nothing to show and are dropped.
 */
export function planSteps(events, { summary = null, finishedRound = null } = {}) {
    const allEvents = events ?? [];
    const sweep = sweepIndexes(allEvents);
    const plan = { steps: [], current: null, isDealing: false, tripleDraw: null, summary, finishedRound };

    for (let index = 0; index < allEvents.length; index += 1) {
        const event = allEvents[index];
        if (event.type === 'phaseChanged') {
            continue;
        }
        addEvent(plan, event, sweep.has(index));
    }

    for (const step of plan.steps) {
        step.moment = pickMoment(step.events);
    }
    return plan.steps;
}

/** How long a step holds before the next one plays, in ms. */
export function holdFor(step, { reduced = false } = {}) {
    let hold = HOLD_MS[step.kind] ?? HOLD_MS.event;
    if (step.tripleDraw) {
        hold = HOLD_MS.tripleDraw;
    }
    let momentHold = 0;
    if (step.moment) {
        momentHold = MOMENT_MS[step.moment.type] ?? 0;
    }

    if (reduced) {
        hold = Math.min(hold, REDUCED_HOLD_MS);
        momentHold = Math.min(momentHold, REDUCED_MOMENT_MS);
    }
    return hold + momentHold;
}

// --- The playback reducer ---------------------------------------------------------------
//
// state: {
//   queue      steps waiting to play
//   current    the step playing now, or null
//   landed     whether the current step's cards have arrived
//   held       Map playerId -> the view.players record to keep showing until released
//   overrides  Map playerId -> a status a played step gave a held player ('busted', 'stayed',
//              'lockedIn', 'luckySeven'), so the chip changes on the beat, not at release
//   releaseAt  Map playerId -> the seq of the last queued step that changes them
//   nextSeq    the seq the next queued step gets
//   summary    the round summary on show (playback pauses while it is), or null
// }

export function initialPlayback() {
    return {
        queue: [],
        current: null,
        landed: false,
        held: new Map(),
        overrides: new Map(),
        releaseAt: new Map(),
        nextSeq: 1,
        summary: null,
    };
}

const STATUS_BY_EVENT = {
    playerBusted: 'busted',
    playerStayed: 'stayed',
    playerLockedIn: 'lockedIn',
    luckySeven: 'luckySeven',
};

// The statuses the step's events give their players, on top of those already given.
function applyStatusEvents(overrides, step) {
    const next = new Map(overrides);
    for (const event of step.events) {
        const status = STATUS_BY_EVENT[event.type];
        if (status) {
            next.set(event.playerId, status);
        }
    }
    return next;
}

/**
 * Queues a batch's steps. `previousPlayers` is view.players from before the batch: the players
 * these steps change keep showing that record until their last step has played.
 */
export function enqueueSteps(state, steps, previousPlayers) {
    if (steps.length === 0) {
        return state;
    }

    const held = new Map(state.held);
    const releaseAt = new Map(state.releaseAt);
    const previousById = new Map((previousPlayers ?? []).map((player) => [player.playerId, player]));
    let nextSeq = state.nextSeq;
    const queued = [];

    for (const step of steps) {
        const seq = nextSeq;
        nextSeq += 1;
        for (const playerId of step.playerIds) {
            if (!held.has(playerId) && previousById.has(playerId)) {
                held.set(playerId, previousById.get(playerId));
            }
            releaseAt.set(playerId, seq);
        }
        queued.push({ ...step, seq });
    }

    const next = { ...state, queue: [...state.queue, ...queued], held, releaseAt, nextSeq };
    if (next.queue.length > MAX_BACKLOG) {
        return skipToEnd(next);
    }
    return next;
}

/** Starts the next queued step, unless one is playing or the summary is on show. */
export function startNextStep(state) {
    if (state.current || state.summary || state.queue.length === 0) {
        return state;
    }
    const [current, ...queue] = state.queue;
    const overrides = applyStatusEvents(state.overrides, current);
    return { ...state, current, queue, overrides, landed: current.arrivingCardIds.length === 0 };
}

export function landStep(state) {
    if (!state.current) {
        return state;
    }
    return { ...state, landed: true };
}

function releasePlayersUpTo(state, seq) {
    const held = new Map(state.held);
    const overrides = new Map(state.overrides);
    const releaseAt = new Map(state.releaseAt);
    for (const [playerId, lastSeq] of state.releaseAt) {
        if (lastSeq <= seq) {
            held.delete(playerId);
            overrides.delete(playerId);
            releaseAt.delete(playerId);
        }
    }
    return { held, overrides, releaseAt };
}

/** Ends the current step: releases the players it was the last change for, shows its summary. */
export function finishStep(state) {
    if (!state.current) {
        return state;
    }
    const released = releasePlayersUpTo(state, state.current.seq);
    let summary = state.summary;
    if (state.current.summary) {
        summary = state.current.summary;
    }
    return { ...state, ...released, current: null, landed: false, summary };
}

/** Closes the round summary so playback goes on (the next round's deal). */
export function dismissSummary(state) {
    return { ...state, summary: null };
}

/**
 * Drops everything still to play and shows the view as it is; the latest round summary in the
 * skipped steps (if any) is kept so a player coming back still sees how the round went.
 */
export function skipToEnd(state) {
    let summary = state.summary;
    for (const step of [state.current, ...state.queue]) {
        if (step?.summary) {
            summary = step.summary;
        }
    }
    return { ...initialPlayback(), nextSeq: state.nextSeq, summary };
}

// --- Reading the state ------------------------------------------------------------------

/** The ids of cards that are in the view but not shown yet (their step hasn't landed). */
export function hiddenCardIds(state) {
    const hidden = new Set();
    for (const step of state.queue) {
        for (const cardId of step.arrivingCardIds) {
            hidden.add(cardId);
        }
    }
    if (state.current && !state.landed) {
        for (const cardId of state.current.arrivingCardIds) {
            hidden.add(cardId);
        }
    }
    return hidden;
}

/**
 * The record to draw for a view player: the held one while their changes are still playing,
 * with any status a played beat gave them (a bust scores 0 at once).
 */
export function shownPlayer(state, viewPlayer) {
    const held = state.held.get(viewPlayer.playerId);
    if (!held) {
        return viewPlayer;
    }
    const status = state.overrides.get(viewPlayer.playerId);
    if (!status) {
        return held;
    }
    let roundScore = held.roundScore;
    if (status === 'busted') {
        roundScore = 0;
    }
    return { ...held, status, roundScore };
}

/**
 * The round still being played back when the view has already dealt the next one: the
 * finishedRound ({ round, dealerId, lines }) of the first round-end step not yet finished, or
 * null. Until that step has played, the table draws these lines and this round number.
 */
export function finishingRound(state) {
    for (const step of [state.current, ...state.queue]) {
        if (step?.finishedRound) {
            return step.finishedRound;
        }
    }
    return null;
}
