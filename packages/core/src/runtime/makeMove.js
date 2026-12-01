// Builds a Move (defineGame.js) for a game's legalMoves. Optional fields left out stay out of
// the move rather than appearing as undefined, so the move is plain JSON, and targets defaults
// to [].
//
// fields: { command, label?, source?, targets?, requestId?, picks? }
const makeMove = ({ command, label, source, targets = [], requestId, picks }) => {
    const move = { command, targets };
    if (label !== undefined) {
        move.label = label;
    }
    if (source !== undefined) {
        move.source = source;
    }
    if (requestId !== undefined) {
        move.requestId = requestId;
    }
    if (picks !== undefined) {
        move.picks = picks;
    }
    return move;
};

export { makeMove };
