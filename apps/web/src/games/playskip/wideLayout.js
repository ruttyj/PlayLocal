// The desktop layout's card sizes. The table fills the window without scrolling: opponents and
// build piles on top, and below them your board beside your hand (or above it, in a tall window).
// Every card is a fraction of the build pile's width, which is the largest that fits both the
// window's height and its width.
// Pure, so it is tested without React.

// Smaller windows (phones, narrow browser windows) keep the shell's single column.
const MIN_WIDTH = 900;
const MIN_HEIGHT = 640;

// The space each arrangement takes: `fixed` px for bars, labels, gaps and padding, and the cards
// in build pile widths (rows stacked up; the widest row across). Side by side, that row is your
// board and hand, so each of your discard piles widens it; stacked, it is the build piles.
const STACKED = { fixedHeight: 385, rowsInCards: 4.82, fixedWidth: 100, columnsInCards: 4.7 };

function sideBySide(discardPiles) {
    return {
        fixedHeight: 345,
        rowsInCards: 3.62,
        fixedWidth: 118 + 8 * discardPiles,
        columnsInCards: 4.6 + 0.5 * discardPiles,
    };
}

const HAND_FRACTION = 0.8;
const FLIGHT_FRACTION = 0.7;
const OPPONENT_FRACTION = 0.5;

const SCREEN_PADDING = 28;
const OPPONENT_GAP = 12;
// A panel's padding and its stock's frame, the gap that comes with each discard pile, and the stock in
// cards (its stack sticks out by a fifth of one).
const OPPONENT_PANEL_EXTRA = 56;
const OPPONENT_PILE_GAP = 4;
const OPPONENT_STOCK_CARDS = 1.2;

function opponentCardWidth(windowWidth, opponentCount, discardPiles, buildWidth) {
    const count = Math.max(opponentCount, 1);
    const panelsWidth = windowWidth - SCREEN_PADDING - OPPONENT_GAP * (count - 1);
    const roomForCards = panelsWidth / count - OPPONENT_PANEL_EXTRA - OPPONENT_PILE_GAP * discardPiles;
    const widestThatFits = roomForCards / (OPPONENT_STOCK_CARDS + discardPiles);
    return Math.min(buildWidth * OPPONENT_FRACTION, widestThatFits);
}

/** The widest build pile an arrangement has room for. */
function buildWidthIn(arrangement, width, height) {
    const byHeight = (height - arrangement.fixedHeight) / arrangement.rowsInCards;
    const byWidth = (width - arrangement.fixedWidth) / arrangement.columnsInCards;
    return Math.min(byHeight, byWidth);
}

/**
 * Card widths in px for a window, or null when it is too small for the desktop layout:
 * { build, hand, flight, opponent, isStacked }, where isStacked puts your hand under your board.
 * Whichever arrangement has the bigger cards is used. discardPiles is how many each player has.
 */
export function wideLayout({ width, height, opponentCount, discardPiles, hasActionPile }) {
    if (width < MIN_WIDTH || height < MIN_HEIGHT) {
        return null;
    }

    const besideHand = buildWidthIn(sideBySide(discardPiles), width, height);
    const stacked = buildWidthIn(STACKED, width, height);
    // Five cards, four gaps of 0.2 cards, and the divider beside the Action pile.
    const roomForActions = (width - SCREEN_PADDING - 8) / 5.8;
    const widest = Math.max(besideHand, stacked);
    const build = hasActionPile ? Math.min(widest, roomForActions) : widest;
    return {
        build: Math.floor(build),
        hand: Math.floor(build * HAND_FRACTION),
        flight: Math.floor(build * FLIGHT_FRACTION),
        opponent: Math.floor(opponentCardWidth(width, opponentCount, discardPiles, build)),
        isStacked: stacked > besideHand,
    };
}
