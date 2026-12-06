// What this device remembers about voice chat: the players it has muted, by player id, across
// rooms and visits, so the friend who shouts stays muted next games night. The mic and deafen
// choices are not kept: every join (including the automatic one on entering a room) starts with
// the mic on.

const STORAGE_KEY = 'play.voice';
// Plenty for everyone this device has ever played with; stops the entry growing forever.
const MAX_REMEMBERED = 200;

/** The player ids this device muted, as a Set. localStorage missing or broken means none. */
export function readLocalMutes(storage = globalThis.localStorage) {
    try {
        const raw = storage?.getItem(STORAGE_KEY);
        if (!raw) {
            return new Set();
        }

        const stored = JSON.parse(raw);
        const ids = Array.isArray(stored?.mutedPlayerIds) ? stored.mutedPlayerIds : [];
        return new Set(ids.filter((id) => typeof id === 'string'));
    } catch {
        return new Set();
    }
}

/** Saves the muted player ids (a Set); the newest are kept when there are too many. */
export function writeLocalMutes(mutedIds, storage = globalThis.localStorage) {
    const ids = [...mutedIds].slice(-MAX_REMEMBERED);
    try {
        storage?.setItem(STORAGE_KEY, JSON.stringify({ mutedPlayerIds: ids }));
    } catch {
        // Not saved (private window, storage full); the mute still holds for this page.
    }
}
