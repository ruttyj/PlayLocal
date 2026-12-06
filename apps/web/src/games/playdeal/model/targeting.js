// "Select a card, then tap where it goes" (UI decision G1), driven only by the server's
// legalMoves. A move names what the player selects (source) and the places they then tap, in
// order (targets): Swap Properties is [their card, your card], rent aimed at one player is
// [your district, the player]. Nothing here knows PlayDeal's rules; it walks the moves.
//
// Places are compared by key. A spot { playerId?, zoneId?, cardId?, area? } is keyed by its most
// specific part, which is also what the table draws as one tappable thing:
//   { playerId: 2, zoneId: 'collection:7', cardId: 31 } -> 'card:31'   (a property to steal)
//   { playerId: 2, zoneId: 'collection:7' }             -> 'zone:collection:7' (a set to take)
//   { area: 'newCollection' }                           -> 'area:newCollection'
//   { playerId: 2 }                                     -> 'player:2'  (who pays)
//
// A selection is { sourceKey, path }: the selected card's key and the target keys tapped so far.

export const NO_SELECTION = Object.freeze({ sourceKey: null, path: [] });

export function spotKey(spot) {
    if (!spot) {
        return null;
    }
    if (spot.cardId !== undefined) {
        return `card:${spot.cardId}`;
    }
    if (spot.zoneId !== undefined) {
        return `zone:${spot.zoneId}`;
    }
    if (spot.area !== undefined) {
        return `area:${spot.area}`;
    }
    if (spot.playerId !== undefined) {
        return `player:${spot.playerId}`;
    }
    return null;
}

export const cardKey = (cardId) => `card:${cardId}`;
export const zoneKey = (zoneId) => `zone:${zoneId}`;
export const areaKey = (area) => `area:${area}`;
export const playerKey = (playerId) => `player:${playerId}`;

// --- Sources -----------------------------------------------------------------

/** The keys of everything the player may select now: the sources of their moves. */
export function sourceKeys(moves) {
    const keys = new Set();
    for (const move of moves) {
        const key = spotKey(move.source);
        if (key) {
            keys.add(key);
        }
    }
    return keys;
}

function targetsOf(move) {
    return move.targets ?? [];
}

// Whether the move starts at the selected card and its first targets are the ones tapped.
function followsSelection(move, selection) {
    if (spotKey(move.source) !== selection.sourceKey) {
        return false;
    }

    const targets = targetsOf(move);
    if (targets.length < selection.path.length) {
        return false;
    }
    for (let index = 0; index < selection.path.length; index += 1) {
        if (spotKey(targets[index]) !== selection.path[index]) {
            return false;
        }
    }
    return true;
}

/** The moves still possible from the selection. */
export function movesFollowing(moves, selection) {
    if (!selection.sourceKey) {
        return [];
    }
    return moves.filter((move) => followsSelection(move, selection));
}

/** Whether the selection still leads to a move (a new update can take moves away). */
export function isSelectionLive(moves, selection) {
    if (!selection.sourceKey) {
        return true;
    }
    return movesFollowing(moves, selection).length > 0;
}

// --- Steps -------------------------------------------------------------------

/**
 * What the selection offers now:
 *   targetKeys  Set of keys to glow: the next place of each move still possible
 *   targetSpots Map(key -> spot) for the same places (to word hints)
 *   finished    moves whose places have all been tapped (for a fresh selection: the moves
 *               with no places at all, such as flipping a wild or saying Nope)
 */
export function nextStep(moves, selection) {
    const targetKeys = new Set();
    const targetSpots = new Map();
    const finished = [];
    const depth = selection.path.length;

    for (const move of movesFollowing(moves, selection)) {
        const targets = targetsOf(move);
        if (targets.length === depth) {
            finished.push(move);
            continue;
        }

        const key = spotKey(targets[depth]);
        targetKeys.add(key);
        targetSpots.set(key, targets[depth]);
    }
    return { targetKeys, targetSpots, finished };
}

/**
 * The selection after tapping `key`, and what the tap settled:
 *   { kind: 'move', move, selection }       exactly one move is complete and nothing goes further
 *   { kind: 'choose', moves, selection }    several moves end here: offer them as verbs
 *   { kind: 'continue', selection }         more places to tap
 *   { kind: 'none', selection }             the key isn't a next place (selection unchanged)
 */
export function tapTarget(moves, selection, key) {
    const { targetKeys } = nextStep(moves, selection);
    if (!targetKeys.has(key)) {
        return { kind: 'none', selection };
    }

    const next = { sourceKey: selection.sourceKey, path: [...selection.path, key] };
    const step = nextStep(moves, next);
    const goesFurther = step.targetKeys.size > 0;
    if (goesFurther) {
        return { kind: 'continue', selection: next };
    }
    if (step.finished.length === 1) {
        return { kind: 'move', move: step.finished[0], selection: next };
    }
    return { kind: 'choose', moves: step.finished, selection: next };
}

/** Selecting a source: a new selection, or none when the same card is tapped again. */
export function toggleSource(selection, key) {
    if (selection.sourceKey === key) {
        return NO_SELECTION;
    }
    return selectSource(key);
}

/** A fresh selection of the source `key`, with no places tapped yet (a drag's pick-up). */
export function selectSource(key) {
    return { sourceKey: key, path: [] };
}

// --- Moves without a source ----------------------------------------------------

/** The first move whose command has this type, or null. */
export function moveOfType(moves, type) {
    return moves.find((move) => move.command?.type === type) ?? null;
}

/** The moves answering one request, by command type: { pay, giveIn, sayNo: [] }. */
export function answersFor(moves, requestId) {
    const answers = { pay: null, giveIn: null, sayNo: [] };
    for (const move of moves) {
        if (move.requestId !== requestId) {
            continue;
        }

        const type = move.command.type;
        if (type === 'pay') {
            answers.pay = move;
        } else if (type === 'giveIn') {
            answers.giveIn = move;
        } else if (type === 'sayNo') {
            answers.sayNo.push(move);
        }
    }
    return answers;
}
