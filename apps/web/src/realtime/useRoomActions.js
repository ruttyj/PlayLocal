// Room actions and game commands for one room, with the error toast and a busy flag every
// caller wants. The server publishes the new room state to everyone (including us), so success
// needs no local update.
import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { playCue, getFeedbackSettings, SHELL_CUES, cueFor } from '@play/ui-kit';
import { errorMessage } from '@/api/http.js';
import { roomStore } from './roomStore.js';

function refusedCue() {
    // The refusal cue is about "self" by definition: it answers this phone's own move.
    return cueFor({ type: 'commandRefused', playerId: 'me' }, 'me', SHELL_CUES, getFeedbackSettings());
}

/**
 * { run(name, body) -> Promise<boolean>, sendCommand(command) -> Promise, busy }
 * `run` resolves false (after a toast) instead of throwing; `sendCommand` rejects, so a table can
 * react to a refused move itself, and plays the refusal cue.
 */
export function useRoomActions(roomId) {
    const [busy, setBusy] = useState(null);

    const run = useCallback(
        async (name, body) => {
            setBusy(name);
            try {
                await roomStore.getState().sendAction(roomId, name, body);
                return true;
            } catch (error) {
                toast.error(errorMessage(error));
                return false;
            } finally {
                setBusy(null);
            }
        },
        [roomId],
    );

    const sendCommand = useCallback(
        async (command) => {
            try {
                return await roomStore.getState().sendCommand(roomId, command);
            } catch (error) {
                playCue(refusedCue());
                throw error;
            }
        },
        [roomId],
    );

    return { run, sendCommand, busy };
}
