// The desktop layout's card sizes. The table fills the window without scrolling: opponents and
// build piles on top, and below them your board beside your hand (or above it, in a tall window).
// Every card is a fraction of the build pile's width, which is the largest that fits both the
// window's height and its width.
// Pure, so it is tested without React.

// Smaller windows (phones, narrow browser windows) keep the shell's single column.
const MIN_WIDTH = 900;
const MIN_HEIGHT = 640;

// The space each arrangement takes: `fixed` px for bars, labels, gaps and padding, and the cards
// in build pile widths (rows stacked up; the widest row across).
const SIDE_BY_SIDE = { fixedHeight: 345, rowsInCards: 3.62, fixedWidth: 150, columnsInCards: 6.6 };
const STACKED = { fixedHeight: 385, rowsInCards: 4.82, fixedWidth: 100, columnsInCards: 4.7 };

const HAND_FRACTION = 0.8;
const FLIGHT_FRACTION = 0.7;
const OPPONENT_FRACTION = 0.5;

const SCREEN_PADDING = 28;
const OPPONENT_GAP = 12;
// A panel's padding, its stock's frame and the gaps between its five cards (the stock, whose stack
// sticks out by a fifth of a card, and four discards).
const OPPONENT_PANEL_EXTRA = 72;
const OPPONENT_CARDS = 5.2;

function opponentCardWidth(windowWidth, opponentCount, buildWidth) {
    const count = Math.max(opponentCount, 1);
    const panelsWidth = windowWidth - SCREEN_PADDING - OPPONENT_GAP * (count - 1);
    const widestThatFits = (panelsWidth / count - OPPONENT_PANEL_EXTRA) / OPPONENT_CARDS;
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
 * Whichever arrangement has the bigger cards is used.
 */
export function wideLayout({ width, height, opponentCount }) {
    if (width < MIN_WIDTH || height < MIN_HEIGHT) {
        return null;
    }

    const sideBySide = buildWidthIn(SIDE_BY_SIDE, width, height);
    const stacked = buildWidthIn(STACKED, width, height);
    const build = Math.max(sideBySide, stacked);
    return {
        build: Math.floor(build),
        hand: Math.floor(build * HAND_FRACTION),
        flight: Math.floor(build * FLIGHT_FRACTION),
        opponent: Math.floor(opponentCardWidth(width, opponentCount, build)),
        isStacked: stacked > sideBySide,
    };
}
