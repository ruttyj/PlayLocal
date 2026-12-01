// The table's running commentary and its big moments, from each MatchUpdate's events (the
// command's events, redacted for this seat) and the view after them. `ctx` is as in words.js:
// { view, cards, nameOf, viewerId }.
import { cardName, cardValue, districtName, hasTag } from './cards.js';
import { lowerYouInside, requestAsk } from './words.js';

// --- Zones ---------------------------------------------------------------------

function zoneKind(zoneId) {
    return String(zoneId ?? '').split(':')[0];
}

function zoneNumber(zoneId) {
    return Number(String(zoneId).split(':')[1]);
}

function nameOfCard(ctx, cardId) {
    const entry = ctx.cards.get(cardId);
    if (!entry) {
        return 'a card';
    }
    return cardName(ctx.view, entry.card);
}

function requestById(ctx, requestId) {
    return ctx.view.requests.find((request) => request.id === requestId) ?? null;
}

// --- Card moves ----------------------------------------------------------------

// The cards a batch moved, grouped by what kind of move it was.
function sortMoves(events) {
    const moves = { draws: new Map(), banked: [], laid: [], placed: [], moved: [], discarded: new Map(), played: [] };
    for (const event of events) {
        if (event.type !== 'cardMoved') {
            continue;
        }

        const from = zoneKind(event.from);
        const to = zoneKind(event.to);
        if (from === 'deck' && to === 'hand') {
            const playerId = zoneNumber(event.to);
            moves.draws.set(playerId, (moves.draws.get(playerId) ?? 0) + 1);
        } else if (from === 'hand' && to === 'bank') {
            moves.banked.push(event);
        } else if (from === 'hand' && to === 'collection') {
            moves.laid.push(event);
        } else if (from === 'pending' && to === 'collection') {
            moves.placed.push(event);
        } else if (from === 'collection' && to === 'collection') {
            moves.moved.push(event);
        } else if (from === 'hand' && to === 'discard') {
            const playerId = zoneNumber(event.from);
            moves.discarded.set(playerId, (moves.discarded.get(playerId) ?? 0) + 1);
        } else if (from === 'hand' && to === 'active') {
            moves.played.push(event);
        }
    }
    return moves;
}

function cardMoveLines(ctx, moves, openedSources) {
    const lines = [];
    for (const [playerId, count] of moves.draws) {
        lines.push(`${ctx.nameOf(playerId)} drew ${count}`);
    }
    for (const event of moves.banked) {
        lines.push(`${ctx.nameOf(zoneNumber(event.from))} banked ${nameOfCard(ctx, event.cardId)}`);
    }
    for (const event of moves.laid) {
        lines.push(`${ctx.nameOf(zoneNumber(event.from))} laid down ${nameOfCard(ctx, event.cardId)}`);
    }
    for (const event of moves.placed) {
        lines.push(`${ctx.nameOf(ctx.cards.get(event.cardId)?.ownerId)} placed ${nameOfCard(ctx, event.cardId)}`);
    }
    for (const event of moves.moved) {
        lines.push(`${ctx.nameOf(ctx.cards.get(event.cardId)?.ownerId)} moved ${nameOfCard(ctx, event.cardId)}`);
    }
    for (const [playerId, count] of moves.discarded) {
        lines.push(`${ctx.nameOf(playerId)} discarded ${count}`);
    }
    // Action cards that opened a request are told by the request; Nopes by the request change.
    for (const event of moves.played) {
        const entry = ctx.cards.get(event.cardId);
        const isNope = Boolean(entry) && hasTag(ctx.view, entry.card, 'declineRequest');
        if (!openedSources.has(event.cardId) && !isNope) {
            lines.push(`${ctx.nameOf(zoneNumber(event.from))} played ${nameOfCard(ctx, event.cardId)}`);
        }
    }
    return lines;
}

// --- Requests ------------------------------------------------------------------

// One line per card played at players: a card aimed at everyone opens a request per target.
function openedLines(ctx, events) {
    const targetsBySource = new Map();
    for (const event of events) {
        if (event.type !== 'requestOpened') {
            continue;
        }
        if (!targetsBySource.has(event.sourceCardId)) {
            targetsBySource.set(event.sourceCardId, { event, targets: [] });
        }
        targetsBySource.get(event.sourceCardId).targets.push(event.targetId);
    }

    const lines = [];
    for (const { event, targets } of targetsBySource.values()) {
        const author = ctx.nameOf(event.authorId);
        const source = nameOfCard(ctx, event.sourceCardId);
        if (targets.length > 1) {
            lines.push(`${author} played ${source} on everyone`);
        } else {
            lines.push(`${author} played ${source} on ${ctx.nameOf(targets[0])}`);
        }
    }
    return { lines, sources: new Set(targetsBySource.keys()) };
}

// What a payment handed over: the value of the cards that went to the author's bank or the
// request's pending zone in this batch.
function paidTotal(ctx, events, request) {
    let total = 0;
    for (const event of events) {
        const isPayment = event.type === 'cardMoved'
            && (event.to === `bank:${request.authorId}` || event.to === `pending:${request.id}`);
        const entry = ctx.cards.get(event.cardId);
        if (isPayment && entry) {
            total += cardValue(ctx.view, entry.card);
        }
    }
    return total;
}

function agreedLine(ctx, events, request) {
    const target = ctx.nameOf(request.targetId);
    const author = ctx.nameOf(request.authorId);
    if (request.kind === 'payValue') {
        const total = paidTotal(ctx, events, request);
        if (total === 0) {
            return `${target} had nothing to pay ${author}`;
        }
        return `${target} paid ${author} ${total}`;
    }
    return `${author} got ${requestAsk(ctx, request)}`;
}

// Whether this batch is the one that settled the request. Placing the last paid or taken card
// closes the request too, but that batch is told by its 'placed' line.
function isSettledHere(events, change) {
    if (change.status !== 'agreed' && change.status !== 'closed') {
        return false;
    }
    const pendingZoneId = `pending:${change.requestId}`;
    const isPlacement = events.some((event) => event.type === 'cardMoved' && event.from === pendingZoneId);
    return !isPlacement;
}

function changedLines(ctx, events) {
    const lines = [];
    for (const event of events) {
        if (event.type !== 'requestChanged') {
            continue;
        }

        const request = requestById(ctx, event.requestId);
        if (!request) {
            continue;
        }
        if (event.status === 'open' && event.noChain.length > 0) {
            lines.push(`${ctx.nameOf(event.noChain[event.noChain.length - 1])} said Nope!`);
        } else if (event.status === 'cancelled') {
            lines.push(`${nameOfCard(ctx, request.sourceCardId)} was cancelled`);
        } else if (isSettledHere(events, event)) {
            lines.push(agreedLine(ctx, events, request));
        }
    }
    return lines;
}

// --- Narration -----------------------------------------------------------------

/** The lines a batch of events adds to the log, oldest first. */
export function narrate(ctx, events) {
    const opened = openedLines(ctx, events);
    const lines = [
        ...cardMoveLines(ctx, sortMoves(events), opened.sources),
        ...opened.lines,
        ...changedLines(ctx, events),
    ];

    for (const event of events) {
        if (event.type === 'wildFlipped') {
            // Only the turn's player flips wilds.
            lines.push(`${ctx.nameOf(ctx.view.turn?.playerId)} flipped a wild to ${districtName(ctx.view, event.activeSet)}`);
        }
        if (event.type === 'turnStarted') {
            lines.push(`${ctx.nameOf(event.playerId)}: turn starts`);
        }
        if (event.type === 'gameWon') {
            lines.push(`${ctx.nameOf(event.playerId)} won!`);
        }
    }
    return lines.map(lowerYouInside);
}

// --- Big moments ----------------------------------------------------------------

/** Each player's complete districts, as a Set of collection ids per player id. */
export function completeSets(view) {
    const complete = new Map();
    for (const player of view.players) {
        const ids = new Set();
        for (const collection of player.collections) {
            if (collection.isComplete) {
                ids.add(collection.id);
            }
        }
        complete.set(player.id, ids);
    }
    return complete;
}

function newlyCompleted(previousView, view) {
    if (!previousView) {
        return null;
    }

    const before = completeSets(previousView);
    for (const player of view.players) {
        for (const collection of player.collections) {
            const wasComplete = before.get(player.id)?.has(collection.id);
            if (collection.isComplete && !wasComplete) {
                return { player, collection };
            }
        }
    }
    return null;
}

/**
 * The cinematic moment a batch deserves (F1 option C for big moments), or null:
 * { kind: 'win' | 'takeover' | 'set' | 'nope', title, detail?, tone? }. A win beats a takeover,
 * which beats a completed set; a Nope is a small physical stamp.
 */
export function bigMomentOf(ctx, events, previousView) {
    const won = events.find((event) => event.type === 'gameWon');
    if (won) {
        const title = won.playerId === ctx.viewerId ? 'You win!' : `${ctx.nameOf(won.playerId)} wins!`;
        return { kind: 'win', title, detail: 'Three districts of Port Merrow' };
    }

    const takeover = events.find((event) => event.type === 'requestOpened' && event.kind === 'stealCollection');
    if (takeover) {
        return {
            kind: 'takeover',
            title: 'Hostile Takeover',
            detail: lowerYouInside(`${ctx.nameOf(takeover.authorId)} → ${ctx.nameOf(takeover.targetId)}: a full set on the line`),
        };
    }

    const completed = newlyCompleted(previousView, ctx.view);
    if (completed) {
        return {
            kind: 'set',
            title: `${districtName(ctx.view, completed.collection.set)} complete`,
            detail: completed.player.id === ctx.viewerId ? 'A full set for you' : `${ctx.nameOf(completed.player.id)} completed a set`,
            tone: ctx.view.propertySets[completed.collection.set]?.colorCode,
        };
    }

    const nope = events.find((event) => event.type === 'requestChanged' && event.status === 'open' && event.noChain.length > 0);
    if (nope) {
        return { kind: 'nope', title: 'Nope!', detail: `${ctx.nameOf(nope.noChain[nope.noChain.length - 1])} said no` };
    }
    return null;
}

/** Whether the batch's card flights use the cinematic timing. */
export function isCinematicBatch(events) {
    for (const event of events) {
        if (event.type === 'gameWon') {
            return true;
        }
        if (event.type === 'requestOpened' && event.kind === 'stealCollection') {
            return true;
        }
    }
    return false;
}
