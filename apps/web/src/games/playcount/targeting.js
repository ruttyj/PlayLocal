// "Select a card, then tap where it goes" (G1 option B), driven only by the server's legalMoves:
// a card is selectable when some move has it as its source, and once selected, the zones those
// moves target glow. Nothing here knows PlayCount's rules.
//
// A move: { command, label?, source?: { zoneId, cardId }, targets: [{ zoneId }], ... }
// PlayCount sends playCard (source -> build:n), discard (hand card -> discard:<seat>:n) and,
// with an empty hand, endTurn (no source, no target).

/**
 * The command as the server takes it. A move's command carries the player's id (core builds it
 * for dispatch), but the server refuses commands that name a player: it sets the id from the
 * seat that sent it.
 */
export function commandToSend(command) {
    const { playerId, ...rest } = command;
    return rest;
}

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
 * Map zoneId -> move for the places the selected card can go (one move per place: PlayCount
 * never offers two different moves onto the same zone). Empty when nothing is selected.
 */
export function targetsFor(bySource, selectedCardId) {
    const targets = new Map();
    for (const move of bySource.get(selectedCardId) ?? []) {
        const zoneId = move.targets?.[0]?.zoneId;
        if (zoneId && !targets.has(zoneId)) {
            targets.set(zoneId, move);
        }
    }
    return targets;
}

/** The move with no card to select (PlayCount's endTurn), or null. */
export function sourcelessMove(legalMoves, type) {
    for (const move of legalMoves ?? []) {
        if (!move.source && move.command?.type === type) {
            return move;
        }
    }
    return null;
}

/** The ids of cards that can go onto some build pile: the table hints them before selection. */
export function buildableCardIds(bySource) {
    const ids = new Set();
    for (const [cardId, moves] of bySource) {
        const goesToBuild = moves.some((move) => move.targets?.[0]?.zoneId?.startsWith('build:'));
        if (goesToBuild) {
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
