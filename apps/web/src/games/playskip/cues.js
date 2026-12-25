// PlaySkip's rows for the F2 cue table. The shell already plays the shared rows (turn start,
// card moved, refused, won/lost) for every update, so the table plays only these.
import { isMilestone } from './moments.js';

export const PLAYSKIP_CUES = {
    // A card added to a streak (the table's own event, hooks.js useStreak): bigger at a milestone,
    // and felt only by the player whose streak it is.
    stockStreak: {
        who: 'all',
        haptic: (event, viewerId) => (event.playerId === viewerId ? [30, 40, 60] : null),
        sound: (event) => (isMilestone(event) ? 'jackpot' : 'reveal'),
    },
    // A stock pile running low (the table's own event, hooks.js useLowStock): an alarm for the last
    // card, felt by everyone because the match may end on it.
    stockLow: {
        who: 'all',
        haptic: (event) => (event.count === 1 ? [60, 40, 60, 40, 120] : [40]),
        sound: (event) => (event.count === 1 ? 'alarm' : 'alert'),
    },
    // A pile reaching 12 and clearing is the game's big moment (F1/F2).
    buildPileCleared: { who: 'all', haptic: [80, 40, 120], sound: 'chime' },
    // A whole round with nobody able to draw or build: the match ends on stock counts.
    gameBlocked: { who: 'all', haptic: null, sound: 'soft' },
};
