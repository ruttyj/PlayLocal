// Planning PlayFlip's playback: a MatchUpdate's events split into beats for ui-kit's playback
// queue (usePlaybackQueue). The view arrives already moved on (a hit that busts, or a Triple Draw
// of three cards, is one update), so each draw flies in on its own beat, a bust or a Lucky Seven
// gets its moment, and the round summary waits for the player. Until a step has played, the
// cards it brings stay hidden and the players it changes keep showing how they were.
//
// Pure: planSteps turns events into steps, holdFor says how long each plays.
//
// A step: {
//   kind           'draw' | 'deal' | 'event' | 'roundEnd' | 'roundStart'
//   events         the events in this beat
//   flightEvents   its cardMoved events worth flying (not the end-of-round sweep or a reshuffle)
//   arrivingCardIds  cards it brings into a line (hidden until it lands; the queue reads it)
//   holds          player ids whose line, status or score it changes (the queue holds their
//                  view.players record until their last step)
//   patch          { playerId: { status, roundScore? } } the beat's statuses, shown on the beat
//   moment         the headline event of the beat, or null
//   drawerId       the player whose line a draw or deal step's card goes to, else null
//   tripleDraw     { playerId, index, of } when the draw is part of a Triple Draw, else null
//   summary        the round summary (roundEnd steps), from model.roundSummaryFrom
//   pause          the summary again when playback should wait on it (not after the last round:
//                  the results screen follows)
//   finishedRound  { round, dealerId, lines: { playerId: [{ id, key }] } } (roundEnd steps): the
//                  round as it ended, drawn until this step has played (see finishingRound)
// }

import { isSweepMove } from './model.js';

// How long each kind of beat holds before the next one plays (ms).
const HOLD_MS = {
    // Your own draw: long enough to see the drawn card big in the middle (PlayFlipDrawReveal).
    draw: 1100,
    tripleDraw: 1300,
    // Someone else's draw only flies into their line (a flight, then its landing).
    othersDraw: 650,
    deal: 300,
    event: 420,
    roundStart: 120,
    roundEnd: 0,
    // The last round's end: long enough to see the final lines before the results.
    finalRoundEnd: 900,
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
    return { kind, events: [], flightEvents: [], arrivingCardIds: [], holds: [], drawerId: null, moment: null, tripleDraw: null, summary: null, finishedRound: null };
}

function addPlayer(step, playerId) {
    if (playerId !== undefined && playerId !== null && !step.holds.includes(playerId)) {
        step.holds.push(playerId);
    }
}

// The players a game event changes: its subject, and both ends of a Lifeline handed over.
function addEventPlayers(step, event) {
    addPlayer(step, event.playerId);
    addPlayer(step, event.toPlayerId);
    addPlayer(step, event.fromPlayerId);
}

const STATUS_BY_EVENT = {
    playerBusted: 'busted',
    playerStayed: 'stayed',
    playerLockedIn: 'lockedIn',
    luckySeven: 'luckySeven',
};

/**
 * The statuses the beat gives its players, for the queue to show on the beat rather than when
 * the player's record is released: { playerId: { status } }, and a bust scores 0 at once.
 * null when the beat changes no status.
 */
function statusPatch(events) {
    let patch = null;
    for (const event of events) {
        const status = STATUS_BY_EVENT[event.type];
        if (!status) {
            continue;
        }
        patch = patch ?? {};
        patch[event.playerId] = { status };
        if (status === 'busted') {
            patch[event.playerId].roundScore = 0;
        }
    }
    return patch;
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
    step.drawerId = drawnPlayerId;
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
        step.patch = statusPatch(step.events);
        if (step.summary && !step.summary.isMatchOver) {
            step.pause = step.summary;
        }
    }
    return plan.steps;
}

function endsTheMatch(step) {
    return step.events.some((event) => event.type === 'matchOver');
}

// Only the drawer sees their card big in the middle (moments.describeDraw), so only they wait on it.
function isOthersDraw(step, viewerId) {
    return step.kind === 'draw'
        && viewerId !== undefined
        && step.drawerId !== viewerId;
}

/**
 * How long a step holds before the next one plays, in ms. viewerId (optional): whose table this
 * is; without it every draw holds as if it were the viewer's own.
 */
export function holdFor(step, { reduced = false, viewerId } = {}) {
    let hold = HOLD_MS[step.kind] ?? HOLD_MS.event;
    if (endsTheMatch(step)) {
        hold = HOLD_MS.finalRoundEnd;
    }
    if (isOthersDraw(step, viewerId)) {
        hold = HOLD_MS.othersDraw;
    }
    // A Triple Draw's cards hold longer whoever draws them: each one updates its banner's count.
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

/**
 * The round still being played back when the view has already dealt the next one: the
 * finishedRound ({ round, dealerId, lines }) of the first round-end step among `pending` (the
 * queue's current and queued steps), or null. Until that step has played, the table draws these
 * lines and this round number.
 */
export function finishingRound(pending) {
    for (const step of pending) {
        if (step.finishedRound) {
            return step.finishedRound;
        }
    }
    return null;
}
