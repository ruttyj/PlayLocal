// Voice chat for the room this tab is in (Zustand): joining and leaving, the mic, deafen, the
// players this phone muted, and who is talking. It belongs to the room, not to a game, so it
// keeps running from the lobby through matches and results (useVoiceRoom mounts it).
//
// state:
//   roomId, me      the room and this phone's player while voice is on (null when off)
//   status          'off' | 'joining' | 'on'
//   error           null, or a sentence about the last failed join
//   sessionId       this phone's voice session (from voiceJoin), null when off
//   micMuted        this phone muted its mic
//   deafened        this phone turned off all incoming voice (and its mic)
//   localMutes      Set of player ids this phone muted (kept across visits, voicePreferences)
//   speakingIds     Set of player ids whose audio is loud right now (raw: useVoice filters it)
//   peers           [{ sessionId, playerId, stream, state }] from the mesh
//   room            the latest RoomView seen, for host mutes and who is in voice
//   leftRoomId      the room whose voice this phone chose to leave, so entering it doesn't join
//                   again by itself (tapping the voice button still does)
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { toast } from 'sonner';
import { CLIENT_MESSAGE } from '@play/protocol';
import { api } from '@/api/http.js';
import { roomStore } from '@/realtime/roomStore.js';
import { SpeakingMeter } from './SpeakingMeter.js';
import { VoiceMesh } from './VoiceMesh.js';
import { hasSession, hostMutedIdsOf, isMicLive, joinErrorMessage, otherSessions } from './voiceLogic.js';
import { readLocalMutes, writeLocalMutes } from './voicePreferences.js';

// What the browser should do to the mic before sending it: the speakerphone at a card table is
// exactly what echo cancellation and noise suppression are for.
const MIC_CONSTRAINTS = {
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: false,
};

const OFF_STATE = {
    roomId: null,
    me: null,
    status: 'off',
    sessionId: null,
    micMuted: false,
    deafened: false,
    speakingIds: new Set(),
    peers: [],
};

/**
 * The browser pieces voice chat uses, swappable for tests:
 *   getMicrophone()        -> Promise<MediaStream>
 *   micPermission()        -> Promise<'granted' | 'prompt' | 'denied' | 'unknown'>
 *   fetchIceServers()      -> Promise<RTCIceServer[]>
 *   createAudioContext()   -> AudioContext
 *   createMesh(options)    -> VoiceMesh
 *   createMeter(options)   -> SpeakingMeter
 *   realtime               the room store (requestVoice, sendVoice, addVoiceSignalListener, subscribe)
 *   storage                where local mutes are kept
 */
function browserEnvironment() {
    return {
        getMicrophone: () => navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS),
        micPermission: readMicPermission,
        fetchIceServers: async () => (await api.get('/api/voice/ice-servers')).iceServers,
        createAudioContext: () => new AudioContext(),
        createMesh: (options) => new VoiceMesh(options),
        createMeter: (options) => new SpeakingMeter(options),
        realtime: roomStore,
        storage: globalThis.localStorage,
    };
}

/** What the browser has decided about the mic; 'unknown' where it can't be asked (older Safari). */
async function readMicPermission() {
    try {
        const status = await navigator.permissions.query({ name: 'microphone' });
        return status.state;
    } catch {
        return 'unknown';
    }
}

// --- The live pieces of one voice session -----------------------------------

/** Stops the mic, the meter and every connection. Safe to call with any of them missing. */
function stopLive(live) {
    live.removeSignalListener?.();
    live.mesh?.close();
    live.meter?.close();
    for (const track of live.stream?.getTracks() ?? []) {
        track.stop();
    }
}

/** The meter watches this phone's mic under `me` and each peer's stream under its player id. */
function watchStreams(meter, me, stream, peers) {
    const wanted = new Map([[me, stream]]);
    for (const peer of peers) {
        if (peer.stream) {
            wanted.set(peer.playerId, peer.stream);
        }
    }
    for (const key of meter.keys()) {
        if (!wanted.has(key)) {
            meter.unwatch(key);
        }
    }
    for (const [key, watchedStream] of wanted) {
        meter.watch(key, watchedStream);
    }
}

// --- Store --------------------------------------------------------------------

/** A voice store; the app uses the one `voiceStore` below. `environment` overrides browser pieces. */
export function createVoiceStore(environment = {}) {
    const env = { ...browserEnvironment(), ...environment };
    // The mic stream, mesh, meter and signal listener while voice is on; never in React state.
    let live = {};
    // Set once the room shows this phone's session; from then on its absence means voice ended.
    let hasSeenOwnSession = false;
    // Goes up on every join and teardown. A join that awaited the mic or a session checks it is
    // still the latest attempt: leaving and joining again meanwhile (React's StrictMode remount
    // does exactly that) must not let the older join carry on, or tear down the newer one.
    let attempt = 0;

    const store = createStore((set, get) => {
        // --- Helpers ---

        function applyMic() {
            const { micMuted, deafened, room, me } = get();
            const isHostMuted = hostMutedIdsOf(room).has(me);
            live.mesh?.setMicEnabled(isMicLive({ micMuted, deafened, isHostMuted }));
        }

        function updatePeers() {
            if (!live.mesh) {
                return;
            }
            const peers = live.mesh.peers();
            watchStreams(live.meter, get().me, live.stream, peers);
            set({ peers });
        }

        function startMesh(sessionId) {
            live.mesh?.close();
            live.mesh = env.createMesh({
                mySessionId: sessionId,
                localStream: live.stream,
                iceServers: live.iceServers,
                sendSignal: (to, signal) => {
                    env.realtime.getState().sendVoice({ type: CLIENT_MESSAGE.VOICE_SIGNAL, roomId: get().roomId, to, signal });
                },
                onChange: updatePeers,
            });
            hasSeenOwnSession = false;
            set({ sessionId, peers: [] });
            applyMic();
            live.mesh.syncPeers(otherSessions(get().room, sessionId));
        }

        async function requestSession(roomId) {
            const body = await env.realtime.getState().requestVoice({ type: CLIENT_MESSAGE.VOICE_JOIN, roomId });
            return body.sessionId;
        }

        function teardown() {
            attempt += 1;
            stopLive(live);
            live = {};
            hasSeenOwnSession = false;
            set({ ...OFF_STATE, speakingIds: new Set() });
        }

        // --- Actions ---

        return {
            ...OFF_STATE,
            error: null,
            localMutes: readLocalMutes(env.storage),
            room: null,
            leftRoomId: null,

            /**
             * Joins the room's voice: asks for the mic, fetches the ICE servers, then takes a
             * session. The mic starts on.
             */
            async join(roomId, me) {
                if (get().status !== 'off') {
                    return;
                }
                attempt += 1;
                const thisAttempt = attempt;
                const isStillWanted = () => attempt === thisAttempt;
                set({ status: 'joining', roomId, me, error: null, leftRoomId: null, micMuted: false, deafened: false });

                try {
                    const [stream, iceServers] = await Promise.all([env.getMicrophone(), env.fetchIceServers()]);
                    if (!isStillWanted()) {
                        // Left while the browser asked for the mic: let it go again.
                        stopLive({ stream });
                        return;
                    }
                    live.stream = stream;
                    live.iceServers = iceServers;
                    live.meter = env.createMeter({
                        context: env.createAudioContext(),
                        onChange: (speakingIds) => set({ speakingIds }),
                    });
                    live.removeSignalListener = env.realtime.getState().addVoiceSignalListener((message) => {
                        if (message.roomId === get().roomId) {
                            live.mesh?.handleSignal(message);
                        }
                    });

                    const sessionId = await requestSession(roomId);
                    if (!isStillWanted()) {
                        // Left (or the room went away) while joining; the teardown that left
                        // already stopped this attempt's mic and meter.
                        env.realtime.getState().sendVoice({ type: CLIENT_MESSAGE.VOICE_LEAVE, roomId });
                        return;
                    }
                    set({ status: 'on' });
                    startMesh(sessionId);
                    updatePeers();
                } catch (error) {
                    if (!isStillWanted()) {
                        // Left meanwhile, and maybe joined again: this failure no longer matters.
                        return;
                    }
                    teardown();
                    set({ error: joinErrorMessage(error) });
                    toast.error(joinErrorMessage(error));
                }
            },

            /**
             * Joins on entering a room whose voice is on, so nobody has to find the voice button
             * first. Skipped when this phone chose to leave this room's voice, and when the
             * browser has already refused the mic (joining would only toast the refusal on
             * every visit; the voice button still lets the player try).
             */
            async autoJoin(roomId, me) {
                if (get().status !== 'off' || get().leftRoomId === roomId) {
                    return;
                }

                const attemptBefore = attempt;
                const permission = await env.micPermission();
                // leave() while the browser answered means the room went away (or StrictMode
                // remounted, and the second mount joins instead).
                const hasLeftMeanwhile = attempt !== attemptBefore;
                if (permission === 'denied' || hasLeftMeanwhile) {
                    return;
                }
                await get().join(roomId, me);
            },

            /** Leaves voice because the player asked to, and remembers not to rejoin this room by itself. */
            leaveByChoice() {
                const { roomId } = get();
                get().leave();
                set({ leftRoomId: roomId });
            },

            /** Leaves the room's voice and lets go of the mic. Also cancels an autoJoin still waiting. */
            leave() {
                const { status, roomId } = get();
                if (status === 'off') {
                    attempt += 1;
                    return;
                }
                env.realtime.getState().sendVoice({ type: CLIENT_MESSAGE.VOICE_LEAVE, roomId });
                teardown();
            },

            /**
             * Takes a fresh session after the socket reconnected: the server ended the old one
             * when its socket closed. The mic stream is kept; only the connections start again.
             */
            async rejoin() {
                const { status, roomId } = get();
                if (status !== 'on') {
                    return;
                }
                try {
                    const sessionId = await requestSession(roomId);
                    if (get().status === 'on') {
                        startMesh(sessionId);
                    }
                } catch (error) {
                    teardown();
                    toast.error(joinErrorMessage(error));
                }
            },

            /**
             * Takes in the latest RoomView: connects to whoever joined, drops whoever left, follows
             * host mutes, and ends voice here when the room no longer lists this phone's session
             * (the host turned voice off, or another tab took over).
             */
            syncRoom(room) {
                set({ room });
                const { status, sessionId } = get();
                if (status !== 'on' || !live.mesh) {
                    return;
                }

                if (hasSession(room, sessionId)) {
                    hasSeenOwnSession = true;
                } else if (hasSeenOwnSession) {
                    teardown();
                    toast('Voice chat ended.');
                    return;
                }
                live.mesh.syncPeers(otherSessions(room, sessionId));
                applyMic();
            },

            toggleMic() {
                set({ micMuted: !get().micMuted });
                applyMic();
            },

            /** Deafen turns incoming voice off and the mic with it; undeafening brings back the mic as it was. */
            toggleDeafen() {
                set({ deafened: !get().deafened });
                applyMic();
            },

            /** Mutes or unmutes `playerId` on this phone only, and remembers it. */
            toggleLocalMute(playerId) {
                const localMutes = new Set(get().localMutes);
                if (localMutes.has(playerId)) {
                    localMutes.delete(playerId);
                } else {
                    localMutes.add(playerId);
                }
                writeLocalMutes(localMutes, env.storage);
                set({ localMutes });
            },
        };
    });

    // A reconnected socket has lost its voice session; take a new one.
    let previousConnection = env.realtime.getState().connection;
    env.realtime.subscribe((state) => {
        const wasDown = previousConnection === 'reconnecting';
        previousConnection = state.connection;
        if (wasDown && state.connection === 'open') {
            store.getState().rejoin();
        }
    });

    return store;
}

export const voiceStore = createVoiceStore();

/** Reads from the app's voice store; re-renders when the selected value changes. */
export function useVoiceStore(selector) {
    return useStore(voiceStore, selector);
}
