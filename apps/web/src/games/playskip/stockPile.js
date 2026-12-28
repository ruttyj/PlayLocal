// How a stock pile looks for the cards left in it: how thick the stack is, and how hot its frame
// gets as it runs out. Pure, so it is tested without React.
import { LOW_STOCK } from './tableModel.js';

// The usual stock for up to four players; a bigger one is drawn no thicker.
const THICKEST_AT = 30;
// Below 1, so the last cards are further apart and each one played shows more near the end.
const SPREAD = 0.7;

/**
 * How far each card under the top one sticks out, as a share of the stack's full depth, nearest
 * first: 1 card -> [], 30 cards -> 29 depths up to 1.
 */
export function stackDepths(count) {
    const under = Math.min(count, THICKEST_AT) - 1;
    const depths = [];
    for (let index = 1; index <= under; index += 1) {
        depths.push((index / (THICKEST_AT - 1)) ** SPREAD);
    }
    return depths;
}

/** 0 for a comfortable stock, then 1, 2, 3 as it gets down to its last three, two and one. */
export function stockHeat(count) {
    if (count < 1 || count > LOW_STOCK) {
        return 0;
    }
    return LOW_STOCK + 1 - count;
}

/** Whether going from `before` to `after` cards is worth telling everyone: running low, or one left. */
function isAlert(before, after) {
    const isNowLow = before > LOW_STOCK && after <= LOW_STOCK;
    const isLastCard = before > 1 && after === 1;
    return after > 0 && (isNowLow || isLastCard);
}

/**
 * The stocks that have just run low, or down to the last card: [{ seat, count }].
 * before, after: { seat: cards left }. A seat not in `before` has nothing to compare with.
 */
export function lowStockAlerts(before, after) {
    const alerts = [];
    for (const [seat, count] of Object.entries(after)) {
        if (isAlert(before[seat], count)) {
            alerts.push({ seat: Number(seat), count });
        }
    }
    return alerts;
}
