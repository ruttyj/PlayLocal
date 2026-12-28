import { phases } from '../turns.js';
import { hasPlayToUndo } from '../guards.js';
import { lastPlay, placeOf } from '../undo.js';

// command: { type: 'askUndo', playerId }
// Asks the other players whether the player's last play, or the discard that ended their turn, may
// be taken back (see undo.js). The turn goes on meanwhile.
const askUndoAction = {
    type: 'askUndo',
    guards: [phases.guard, hasPlayToUndo],
    apply(state, command, events) {
        const play = lastPlay(state);
        state.turn.undoRequest = { approvedBy: [] };
        events.emit('undoAsked', { playerId: command.playerId, cardId: play.cardId, ...placeOf(play) });
    },
};

export { askUndoAction };
