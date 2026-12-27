// The queue of big callouts over the table ("Your turn", "Last card!", "On fire!"). They show one
// at a time; when several come at once the most useful goes first and the others wait their turn.
// Pure, so it is tested without React.

export const CALLOUT = { TURN: 'turn', LOW_STOCK: 'lowStock', STREAK: 'streak', UNDO: 'undo' };

const PRIORITY = [CALLOUT.TURN, CALLOUT.LOW_STOCK, CALLOUT.STREAK, CALLOUT.UNDO];

/**
 * The queue with `callout` added: { kind, moment (ui-kit FullScreenMoment), holdMs }. The first in
 * the queue is showing, so it stays first; the rest are in order of priority, then of arrival.
 */
export function withCallout(queue, callout) {
    const rank = PRIORITY.indexOf(callout.kind);
    let position = queue.length;
    while (position > 1 && PRIORITY.indexOf(queue[position - 1].kind) > rank) {
        position -= 1;
    }
    return [...queue.slice(0, position), callout, ...queue.slice(position)];
}

/** The queue without any callout of this kind, showing or waiting. */
export function withoutKind(queue, kind) {
    const kept = queue.filter((callout) => callout.kind !== kind);
    return kept.length === queue.length ? queue : kept;
}
