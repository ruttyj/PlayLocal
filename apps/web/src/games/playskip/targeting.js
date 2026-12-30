// "Select a card, then tap where it goes" (G1 option B), driven only by the moves on offer (the
// server's legalMoves, or onTheirWay.js's): a card is selectable when some move has it as its source,
// and once selected, the zones those moves target glow. Nothing here knows PlaySkip's rules.
//
// A move: { command, label?, source?: { zoneId, cardId }, targets: [{ zoneId }], ... }
// PlaySkip sends playCard (source -> build:n), discard (hand card -> discard:<seat>:n) and, with no
// source or target, endTurn (with an empty hand), askUndo and, in another player's turn, answerUndo.

/** Map cardId -> the moves that start by selecting that card. */
export function movesBySource(legalMoves) {
    const bySource = new Map();
    for (const move of legalMoves ?? []) {
        const cardId = move.source?.cardId;
        if (cardId === undefined || cardId === null) {
            continue;
        }
        if (!bySource.has(cardId)) {
            bySource.set(cardId, []);
        }
        bySource.get(cardId).push(move);
    }
    return bySource;
}

/**
 * The place a move puts its card: the zone or, for a ± or ×÷ card, which can be played two ways, the half
 * of the zone for this way, such as 'build:2:MINUS'.
 */
function placeOf(move) {
    const zoneId = move.targets?.[0]?.zoneId;
    const { operation } = move.command;
    return operation ? `${zoneId}:${operation}` : zoneId;
}

/** Map place -> move for the places the selected card can go. Empty when nothing is selected. */
export function targetsFor(bySource, selectedCardId) {
    const targets = new Map();
    for (const move of bySource.get(selectedCardId) ?? []) {
        const place = placeOf(move);
        if (place) {
            targets.set(place, move);
        }
    }
    return targets;
}

/** The legal move that puts the same card in the same place as `move`, or null. */
export function sameMove(legalMoves, move) {
    const targets = targetsFor(movesBySource(legalMoves), move.source.cardId);
    return targets.get(placeOf(move)) ?? null;
}

/** The places in one zone: [{ place, move }], two for the halves of a build pile, else one or none. */
export function targetsIn(targets, zoneId) {
    const inZone = [];
    for (const [place, move] of targets) {
        if (move.targets[0].zoneId === zoneId) {
            inZone.push({ place, move });
        }
    }
    return inZone;
}

/** The move of this type that has no card to select (endTurn, askUndo), or null. */
export function sourcelessMove(legalMoves, type) {
    for (const move of legalMoves ?? []) {
        if (!move.source && move.command?.type === type) {
            return move;
        }
    }
    return null;
}

/** Hint playable cards before selection, including those that go to the action pile. */
export function buildableCardIds(bySource) {
    const ids = new Set();
    for (const [cardId, moves] of bySource) {
        const playable = moves.some((move) => {
            const zoneId = move.targets?.[0]?.zoneId;
            return zoneId === 'action' || zoneId?.startsWith('build:');
        });
        if (playable) {
            ids.add(cardId);
        }
    }
    return ids;
}

/**
 * What a tap on a card does to the selection: the same card again clears it, any other source
 * selects that one, and a card that isn't a source changes nothing.
 */
export function nextSelection(selectedCardId, tappedCardId, bySource) {
    if (tappedCardId === selectedCardId) {
        return null;
    }
    if (bySource.has(tappedCardId)) {
        return tappedCardId;
    }
    return selectedCardId;
}
