// PlayCount's rows for the F2 cue table. The shell already plays the shared rows (turn start,
// card moved, refused, won/lost) for every update, so the table plays only these.
export const PLAYCOUNT_CUES = {
    // A pile reaching 12 and clearing is the game's big moment (F1/F2).
    buildPileCleared: { who: 'all', haptic: [80, 40, 120], sound: 'chime' },
    // A whole round with nobody able to draw or build: the match ends on stock counts.
    gameBlocked: { who: 'all', haptic: null, sound: 'soft' },
};
