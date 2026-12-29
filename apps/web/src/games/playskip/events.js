// Reading a MatchUpdate's events for PlaySkip's motion and cues. Pure, so it is tested
// without React.
//
// The events PlaySkip sends: cardMoved { cardId, from, to } (cardId null when this viewer may
// not see the card), turnStarted { playerId }, buildPileCleared { pileNumber }, gameBlocked {},
// core's phaseChanged, and for taking a play back undoAsked { playerId, cardId, buildPile },
// undoAnswered { playerId, approve }, playUndone { playerId, cardId, buildPile } and
// undoDropped { playerId } (the player on turn carried on). undoAsked and playUndone have discardPile
// instead of buildPile for a discard.

/** A card leaving a shared pile for the deck: one of the twelve moves of a build pile clearing, or a used Swap. */
export function isClearMove(event) {
    return event.type === 'cardMoved'
        && typeof event.from === 'string'
        && (event.from.startsWith('build:') || event.from === 'action')
        && event.to === 'deck';
}

/** A card drawn into a hand. */
export function isDraw(event) {
    return event.type === 'cardMoved' && event.from === 'deck' && event.to.startsWith('hand:');
}

/**
 * The events split so a pile clearing waits for the card that completed it: [before, clear...].
 * A batch with no clearing comes back as one segment. Each clearing starts a new segment, which
 * runs on to the next clearing (so the hand refill after it travels with it). A used Swap waits the
 * same way, so that it lands on the Action pile before it leaves.
 *   [play 12 -> build:2, 12x build:2 -> deck, buildPileCleared, draw x2]
 *   -> [[play], [12x clear, buildPileCleared, draw x2]]
 */
export function splitAtClears(events) {
    const segments = [[]];
    let previousWasClear = false;
    for (const event of events ?? []) {
        const isClear = isClearMove(event);
        const startsClearing = isClear && !previousWasClear;
        const current = segments[segments.length - 1];
        if (startsClearing && current.length > 0) {
            segments.push([event]);
        } else {
            current.push(event);
        }
        if (event.type === 'cardMoved') {
            previousWasClear = isClear;
        }
    }
    return segments;
}

/** The build pile numbers cleared in these events. */
export function clearedPiles(events) {
    const piles = [];
    for (const event of events ?? []) {
        if (event.type === 'buildPileCleared') {
            piles.push(event.pileNumber);
        }
    }
    return piles;
}

/** Big moments get the cinematic timing (F1): a pile completing 12 and clearing. */
export function isBigMoment(events) {
    return clearedPiles(events).length > 0;
}

/**
 * A move of an undo: the card going from its build pile back to where it was played from, a card that
 * was under it coming back out of the deck, a discard going back to the hand, or a card that the next
 * player had drawn going back to the deck. The cards a Swap returns look like that last one too, but
 * the cards it draws come first.
 */
export function isUndoMove(event) {
    if (event.type !== 'cardMoved') {
        return false;
    }
    const leavesPile = Boolean(event.from?.startsWith('build:')) && event.to !== 'deck';
    const returnsToPile = event.from === 'deck' && event.to.startsWith('build:');
    const leavesDiscards = Boolean(event.from?.startsWith('discard:')) && event.to.startsWith('hand:');
    const returnsToDeck = Boolean(event.from?.startsWith('hand:')) && event.to === 'deck';
    return leavesPile || returnsToPile || leavesDiscards || returnsToDeck;
}

/** The event that ended a request to take a play back (undone, refused or dropped), or null. */
export function undoEnding(events) {
    for (const event of events) {
        const isRefusal = event.type === 'undoAnswered' && !event.approve;
        if (event.type === 'playUndone' || event.type === 'undoDropped' || isRefusal) {
            return event;
        }
    }
    return null;
}
