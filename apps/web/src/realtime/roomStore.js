// The live state of the rooms this tab is in, fed by the realtime socket (Zustand). Each room
// keeps its RoomView, this seat's latest MatchUpdate and its stream position (epoch, seq), which
// is sent back on resubscribe so the server can tell whether anything was missed.
//
// state:
//   connection   'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed'
//   wasConnected true once the socket has opened; the reconnect banner only shows after that
//   rooms        { [roomId]: RoomEntry }
// RoomEntry: { room, match, epoch, seq, removed, error }
//   match    null, or this seat's latest MatchUpdate of the room's latest match (room.match.id):
//            never an update left over from an earlier match
//   removed  null, or why the socket stopped hearing the room ('removed' message)
//   error    null, or the ErrorBody of a refused subscribe
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { CLIENT_MESSAGE, SERVER_MESSAGE } from '@play/protocol';
import { RealtimeClient } from './RealtimeClient.js';

const EMPTY_ENTRY = Object.freeze({ room: null, match: null, epoch: null, seq: null, removed: null, error: null });

function entryOf(state, roomId) {
    return state.rooms[roomId] ?? EMPTY_ENTRY;
}

function withEntry(state, roomId, changes) {
    return { rooms: { ...state.rooms, [roomId]: { ...entryOf(state, roomId), ...changes } } };
}

// --- Message handling (pure: state + message -> changes) --------------------

// Starting a match (or a rematch) sends the room, then the new match's first update, as two
// messages, and the screen renders in between. So the room drops the previous match's update:
// otherwise the new match's table would first be drawn from the old one (another game's view,
// or the old match's final cues played again). The server always sends a match's room before
// its updates, so an update that arrives is always of the room's latest match.
function roomChanges(entry, room) {
    const changes = { room };
    const isOfAnotherMatch = entry.match !== null && entry.match.matchId !== room.match?.id;
    if (isOfAnotherMatch) {
        changes.match = null;
    }
    return changes;
}

/** The state changes for one server message, or null when it changes nothing. */
export function reduceMessage(state, message) {
    const { roomId } = message;
    switch (message.type) {
        case SERVER_MESSAGE.SUBSCRIBED:
            return withEntry(state, roomId, { epoch: message.epoch, seq: message.seq, removed: null, error: null });
        case SERVER_MESSAGE.RESYNC:
            // The snapshot that follows is the truth; the old match must not linger meanwhile.
            return withEntry(state, roomId, { match: null });
        case SERVER_MESSAGE.ROOM:
            return withEntry(state, roomId, {
                ...roomChanges(entryOf(state, roomId), message.room),
                epoch: message.epoch,
                seq: message.seq,
            });
        case SERVER_MESSAGE.MATCH:
            return withEntry(state, roomId, { match: message.match, epoch: message.epoch, seq: message.seq });
        case SERVER_MESSAGE.REMOVED:
            return withEntry(state, roomId, { removed: message.reason ?? 'removed' });
        case SERVER_MESSAGE.ERROR:
            if (!roomId) {
                return null;
            }
            return withEntry(state, roomId, { error: { code: message.code, message: message.message } });
        default:
            return null;
    }
}

// --- Store ------------------------------------------------------------------

/**
 * A room store with its own socket. `createClient(handlers)` makes the RealtimeClient (tests
 * pass a fake). The app uses the one `roomStore` below.
 */
export function createRoomStore({ createClient = (handlers) => new RealtimeClient(handlers) } = {}) {
    let client = null;
    // Rooms to (re)subscribe whenever the socket opens.
    const subscriptions = new Set();
    // Called with each voice signal: they're for the voice chat, not the room's state.
    const voiceSignalListeners = new Set();

    const store = createStore((set, get) => {
        // epoch and lastSeq go together or not at all: a first subscribe has no position.
        function sendSubscribe(roomId) {
            const entry = entryOf(get(), roomId);
            const message = { type: CLIENT_MESSAGE.SUBSCRIBE, roomId };
            if (entry.epoch !== null && entry.seq !== null) {
                message.epoch = entry.epoch;
                message.lastSeq = entry.seq;
            }
            client.send(message);
        }

        function ensureClient() {
            if (client) {
                return client;
            }
            client = createClient({
                onStatus: (connection) => {
                    set((state) => ({ connection, wasConnected: state.wasConnected || connection === 'open' }));
                },
                onOpen: () => {
                    for (const roomId of subscriptions) {
                        sendSubscribe(roomId);
                    }
                },
                onMessage: (message) => {
                    if (message.type === SERVER_MESSAGE.VOICE_SIGNAL) {
                        for (const listener of voiceSignalListeners) {
                            listener(message);
                        }
                        return;
                    }
                    const changes = reduceMessage(get(), message);
                    if (changes) {
                        set(changes);
                    }
                },
            });
            client.connect();
            return client;
        }

        return {
            connection: 'idle',
            wasConnected: false,
            rooms: {},

            /** Starts hearing a room (opening the socket if needed). `room` seeds the view at once. */
            subscribe(roomId, room) {
                if (room) {
                    set((state) => withEntry(state, roomId, { ...roomChanges(entryOf(state, roomId), room), removed: null, error: null }));
                }
                subscriptions.add(roomId);
                ensureClient();
                if (client.isOpen) {
                    sendSubscribe(roomId);
                }
            },

            unsubscribe(roomId) {
                subscriptions.delete(roomId);
                client?.send({ type: CLIENT_MESSAGE.UNSUBSCRIBE, roomId });
            },

            /** Runs a room action; resolves with the result body or rejects with an ApiError. */
            sendAction(roomId, name, body = {}) {
                ensureClient();
                return client.request({ type: CLIENT_MESSAGE.ACTION, roomId, name, body });
            },

            /** Sends a game command to the room's match. */
            sendCommand(roomId, command) {
                ensureClient();
                return client.request({ type: CLIENT_MESSAGE.COMMAND, roomId, command });
            },

            // --- Voice chat (see src/voice) ---

            /** Sends a voice message that the server answers with `result` (voiceJoin). */
            requestVoice(message) {
                ensureClient();
                return client.request(message);
            },

            /** Sends a voice message that gets no answer (voiceLeave, voiceSignal); returns whether it went. */
            sendVoice(message) {
                ensureClient();
                return client.send(message);
            },

            /** Calls `listener(message)` with every voice signal; returns a function that stops it. */
            addVoiceSignalListener(listener) {
                voiceSignalListeners.add(listener);
                return () => voiceSignalListeners.delete(listener);
            },

            /** Forgets a room (after leaving it). */
            forget(roomId) {
                subscriptions.delete(roomId);
                set((state) => {
                    const rooms = { ...state.rooms };
                    delete rooms[roomId];
                    return { rooms };
                });
            },
        };
    });
    return store;
}

export const roomStore = createRoomStore();

/** Reads from the app's room store; re-renders when the selected value changes. */
export function useRoomStore(selector) {
    return useStore(roomStore, selector);
}

/** The live entry for one room (EMPTY_ENTRY until anything arrives). */
export function useRoomEntry(roomId) {
    return useRoomStore((state) => entryOf(state, roomId));
}
