// PlaySkip's callouts: your turn, a stock pile running out, a player's streak (stock cards
// played in one turn, which is what wins the race), and how a request to take a play back ended.
// Pure, so it is tested without React.
import { isAboutDiscard, nameOf } from './tableModel.js';

// From this many stock cards in a turn, a counter shows on the player's stock pile.
const STREAK_STARTS_AT = 2;
// Every this many, the big badge shows too.
const MILESTONE_EVERY = 5;
const LOW_STOCK_TONE = '#e8590c';
const LAST_CARD_TONE = '#d6002a';
const FIRE_TONE = '#e0361b';
const UNSTOPPABLE_TONE = '#8b2be2';

/** No stock cards played yet. A run: { seat, count }, the stock cards `seat` has played this turn. */
export const NO_STOCK_RUN = { seat: null, count: 0 };

/** 'stock:3' played onto a shared pile -> 3; null for any other event. */
function stockPlaySeat(event) {
    const isStockPlay = event.type === 'cardMoved'
        && Boolean(event.from?.startsWith('stock:'))
        && (event.to === 'action' || event.to?.startsWith('build:'));
    if (!isStockPlay) {
        return null;
    }
    return Number(event.from.split(':')[1]);
}

/** The run after these events: a stock card adds to it and a new turn starts it again. */
export function stockRunAfter(run, events) {
    let current = run;
    for (const event of events) {
        if (event.type === 'turnStarted') {
            current = NO_STOCK_RUN;
        }

        const seat = stockPlaySeat(event);
        if (seat !== null) {
            const count = current.seat === seat ? current.count + 1 : 1;
            current = { seat, count };
        }
    }
    return current;
}

export function isStreak(run) {
    return run.count >= STREAK_STARTS_AT;
}

/** Whether the run has just reached 5, 10, 15... stock cards. */
export function isMilestone(run) {
    return run.count > 0 && run.count % MILESTONE_EVERY === 0;
}

function milestoneTitle(run, mySeat) {
    if (run.count > MILESTONE_EVERY) {
        return 'Unstoppable!';
    }
    if (run.seat === mySeat) {
        return "You're on fire!";
    }
    return 'On fire!';
}

/** The ui-kit FullScreenMoment for a run that has reached a milestone. */
export function milestoneMoment(run, players, mySeat) {
    return {
        key: `streak-${run.seat}-${run.count}`,
        title: milestoneTitle(run, mySeat),
        detail: `${nameOf(players, run.seat, mySeat)} · ${run.count} stock cards this turn`,
        tone: run.count > MILESTONE_EVERY ? UNSTOPPABLE_TONE : FIRE_TONE,
        look: 'stamp',
        celebrate: true,
    };
}

/** The ui-kit FullScreenMoment for a stock pile that has just run low (stockPile.js lowStockAlerts). */
export function lowStockMoment({ seat, count }, players, mySeat) {
    const isLastCard = count === 1;
    const cards = isLastCard ? 'card' : 'cards';
    return {
        key: `low-${seat}-${count}`,
        title: isLastCard ? 'Last card!' : `${count} to go!`,
        detail: `${nameOf(players, seat, mySeat)} · ${count} stock ${cards} left`,
        tone: isLastCard ? LAST_CARD_TONE : LOW_STOCK_TONE,
        look: 'stamp',
        celebrate: isLastCard,
    };
}

/** Where a playUndone event took the card from: 'pile 3', 'your discard pile' or 'their discard pile'. */
function takenBackFrom(undone, mySeat) {
    if (!isAboutDiscard(undone)) {
        return `pile ${undone.buildPile}`;
    }
    return undone.playerId === mySeat ? 'your discard pile' : 'their discard pile';
}

/**
 * The ui-kit FullScreenMoment for how a request to take a play back ended (events.js undoEnding).
 * card names the card asked about (faces.js cardWord), and wasDiscard says whether it was a discard.
 */
export function undoMoment(ending, { card, wasDiscard }, players, mySeat) {
    const name = nameOf(players, ending.playerId, mySeat);
    if (ending.type === 'playUndone') {
        const place = takenBackFrom(ending, mySeat);
        return { key: 'undo-done', title: 'Taken back', detail: `${name} took back the ${card} from ${place}`, look: 'stamp' };
    }
    const reason = ending.type === 'undoDropped' ? 'played on' : 'said no';
    return { key: 'undo-refused', title: wasDiscard ? 'The discard stands' : 'The play stands', detail: `${name} ${reason}`, look: 'stamp' };
}

/** The ui-kit FullScreenMoment for the viewer's turn; `showing` counts them, so each one stamps. */
export function turnMoment(showing) {
    return { key: `turn-${showing}`, title: 'Your turn', look: 'stamp' };
}
