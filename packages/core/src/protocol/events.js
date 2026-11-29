// Event types that core modules emit themselves. Each game spreads these into its own event
// list, so the client sees one list per game.
const CoreEvent = {
    CARD_MOVED: 'cardMoved',
    PHASE_CHANGED: 'phaseChanged', // { playerId, phase }: emitted by the phase machine's settle
};

export { CoreEvent };
