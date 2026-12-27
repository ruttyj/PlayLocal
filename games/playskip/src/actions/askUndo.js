import { phases } from '../turns.js';
import { isTurnOwner, hasPlayToUndo } from '../guards.js';
import { lastPlay } from '../undo.js';

// command: { type: 'askUndo', playerId }
// Asks the other players whether the last play may be taken back (see undo.js). The player's turn
// goes on meanwhile.
const askUndoAction = {
    type: 'askUndo',
    guards: [isTurnOwner, phases.guard, hasPlayToUndo],
    apply(state, command, events) {
        const { cardId, buildPile } = lastPlay(state);
        state.turn.undoRequest = { approvedBy: [] };
        events.emit('undoAsked', { playerId: command.playerId, cardId, buildPile });
    },
};

export { askUndoAction };
