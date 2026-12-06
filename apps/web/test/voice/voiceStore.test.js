import { describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';
import { CLIENT_MESSAGE } from '@play/protocol';
import { createVoiceStore } from '@/voice/voiceStore.js';

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

// The voice store with every browser piece faked: the mic, the ICE servers, the mesh, the meter
// and the realtime socket.

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function fakeStream() {
    const track = { kind: 'audio', enabled: true, stopped: false, stop() { this.stopped = true; } };
    return { track, getTracks: () => [track], getAudioTracks: () => [track] };
}

function fakeMesh(options) {
    return {
        options,
        synced: [],
        micEnabled: [],
        isClosed: false,
        signals: [],
        syncPeers(sessions) {
            this.synced.push(sessions);
        },
        setMicEnabled(isEnabled) {
            this.micEnabled.push(isEnabled);
        },
        handleSignal(message) {
            this.signals.push(message);
        },
        peers: () => [],
        close() {
            this.isClosed = true;
        },
    };
}

function fakeMeter() {
    return { watch: vi.fn(), unwatch: vi.fn(), keys: () => [], close: vi.fn() };
}

function fakeRealtime() {
    const sent = [];
    const listeners = new Set();
    let sessionCounter = 0;
    const realtime = createStore(() => ({
        connection: 'open',
        requestVoice: vi.fn(async () => {
            sessionCounter += 1;
            return { sessionId: `s${sessionCounter}` };
        }),
        sendVoice: (message) => {
            sent.push(message);
            return true;
        },
        addVoiceSignalListener: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    }));
    return { realtime, sent, emitSignal: (message) => listeners.forEach((listener) => listener(message)) };
}

function memoryStorage() {
    const values = new Map();
    return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

function setUp({ getMicrophone, micPermission } = {}) {
    const stream = fakeStream();
    const meshes = [];
    const { realtime, sent, emitSignal } = fakeRealtime();
    const storage = memoryStorage();
    const store = createVoiceStore({
        getMicrophone: getMicrophone ?? (async () => stream),
        micPermission: micPermission ?? (async () => 'prompt'),
        fetchIceServers: async () => [{ urls: ['stun:test'] }],
        createAudioContext: () => ({}),
        createMesh: (options) => {
            const mesh = fakeMesh(options);
            meshes.push(mesh);
            return mesh;
        },
        createMeter: () => fakeMeter(),
        realtime,
        storage,
    });
    return { store, stream, meshes, realtime, sent, emitSignal, storage };
}

function roomWith(participants, members = []) {
    return { id: 'room1', voice: { enabled: null, participants }, members };
}

describe('voiceStore', () => {
    it('joins with the mic on, takes a session and connects to whoever else is in voice', async () => {
        const { store, meshes, realtime } = setUp();
        store.getState().syncRoom(roomWith([{ playerId: 'jo', sessionId: 'sx' }]));

        await store.getState().join('room1', 'me');

        expect(realtime.getState().requestVoice).toHaveBeenCalledWith({ type: CLIENT_MESSAGE.VOICE_JOIN, roomId: 'room1' });
        expect(store.getState()).toMatchObject({ status: 'on', sessionId: 's1', micMuted: false, deafened: false });
        expect(meshes[0].options.mySessionId).toBe('s1');
        expect(meshes[0].options.iceServers).toEqual([{ urls: ['stun:test'] }]);
        expect(meshes[0].micEnabled.at(-1)).toBe(true);
        expect(meshes[0].synced.at(-1)).toEqual([{ playerId: 'jo', sessionId: 'sx' }]);
    });

    it('passes signals for its room to the mesh and sends the mesh\'s signals through the socket', async () => {
        const { store, meshes, sent, emitSignal } = setUp();
        await store.getState().join('room1', 'me');

        emitSignal({ roomId: 'room1', from: 'sx', signal: { kind: 'offer', sdp: 'x' } });
        emitSignal({ roomId: 'other', from: 'sy', signal: { kind: 'offer', sdp: 'y' } });
        expect(meshes[0].signals.map((signal) => signal.from)).toEqual(['sx']);

        meshes[0].options.sendSignal('sx', { kind: 'answer', sdp: 'z' });
        expect(sent.at(-1)).toEqual({ type: CLIENT_MESSAGE.VOICE_SIGNAL, roomId: 'room1', to: 'sx', signal: { kind: 'answer', sdp: 'z' } });
    });

    it('silences the mic when muted, deafened or muted by the host', async () => {
        const { store, meshes } = setUp();
        await store.getState().join('room1', 'me');
        const mesh = meshes[0];

        store.getState().toggleMic();
        expect(mesh.micEnabled.at(-1)).toBe(false);
        store.getState().toggleMic();
        store.getState().toggleDeafen();
        expect(mesh.micEnabled.at(-1)).toBe(false);
        store.getState().toggleDeafen();
        expect(mesh.micEnabled.at(-1)).toBe(true);

        store.getState().syncRoom(roomWith([{ playerId: 'me', sessionId: 's1' }], [{ playerId: 'me', voiceMuted: true }]));
        expect(mesh.micEnabled.at(-1)).toBe(false);
    });

    it('ends voice here once the room stops listing this phone\'s session', async () => {
        const { store, stream, meshes } = setUp();
        await store.getState().join('room1', 'me');
        store.getState().syncRoom(roomWith([{ playerId: 'me', sessionId: 's1' }]));

        store.getState().syncRoom(roomWith([]));

        expect(store.getState().status).toBe('off');
        expect(meshes[0].isClosed).toBe(true);
        expect(stream.track.stopped).toBe(true);
    });

    it('leaving sends voiceLeave and lets go of the mic', async () => {
        const { store, stream, sent } = setUp();
        await store.getState().join('room1', 'me');

        store.getState().leave();

        expect(sent.at(-1)).toEqual({ type: CLIENT_MESSAGE.VOICE_LEAVE, roomId: 'room1' });
        expect(stream.track.stopped).toBe(true);
        expect(store.getState().status).toBe('off');
    });

    it('a refused microphone leaves voice off with a sentence, and takes no session', async () => {
        const denied = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
        const { store, realtime } = setUp({ getMicrophone: async () => { throw denied; } });

        await store.getState().join('room1', 'me');

        expect(store.getState().status).toBe('off');
        expect(store.getState().error).toMatch(/Allow the microphone/);
        expect(realtime.getState().requestVoice).not.toHaveBeenCalled();
    });

    it('lets go of a mic that arrives after the player already left', async () => {
        let grantMic;
        const stream = fakeStream();
        const { store, realtime } = setUp({ getMicrophone: () => new Promise((resolve) => { grantMic = () => resolve(stream); }) });

        const joining = store.getState().join('room1', 'me');
        await flush();
        store.getState().leave();
        grantMic();
        await joining;

        expect(stream.track.stopped).toBe(true);
        expect(realtime.getState().requestVoice).not.toHaveBeenCalled();
    });

    it('a join still asking for the mic when the player leaves and joins again leaves the new join alone', async () => {
        const grants = [];
        const streams = [fakeStream(), fakeStream()];
        const { store } = setUp({ getMicrophone: () => new Promise((resolve) => { grants.push(resolve); }) });

        const first = store.getState().join('room1', 'me');
        await flush();
        store.getState().leave();
        const second = store.getState().join('room1', 'me');
        await flush();
        grants[0](streams[0]);
        await first;
        grants[1](streams[1]);
        await second;

        expect(streams[0].track.stopped).toBe(true);
        expect(streams[1].track.stopped).toBe(false);
        expect(store.getState()).toMatchObject({ status: 'on', sessionId: 's1' });
    });

    describe('joining by itself on entering a room', () => {
        it('joins with the mic on', async () => {
            const { store } = setUp();

            await store.getState().autoJoin('room1', 'me');

            expect(store.getState()).toMatchObject({ status: 'on', roomId: 'room1', micMuted: false });
        });

        it('doesn\'t ask again once the browser has refused the mic', async () => {
            const getMicrophone = vi.fn(async () => fakeStream());
            const { store } = setUp({ getMicrophone, micPermission: async () => 'denied' });

            await store.getState().autoJoin('room1', 'me');

            expect(getMicrophone).not.toHaveBeenCalled();
            expect(store.getState().status).toBe('off');
        });

        it('stays out of a room whose voice the player chose to leave, until they join by hand', async () => {
            const { store } = setUp();
            await store.getState().autoJoin('room1', 'me');

            store.getState().leaveByChoice();
            await store.getState().autoJoin('room1', 'me');
            expect(store.getState().status).toBe('off');

            await store.getState().join('room1', 'me');
            store.getState().leave();
            await store.getState().autoJoin('room1', 'me');
            expect(store.getState().status).toBe('on');
        });

        it('still joins another room after leaving one by choice', async () => {
            const { store } = setUp();
            await store.getState().autoJoin('room1', 'me');
            store.getState().leaveByChoice();

            await store.getState().autoJoin('room2', 'me');

            expect(store.getState()).toMatchObject({ status: 'on', roomId: 'room2' });
        });

        it('doesn\'t join a room left while the browser was answering about the mic', async () => {
            let answer;
            const getMicrophone = vi.fn(async () => fakeStream());
            const { store } = setUp({ getMicrophone, micPermission: () => new Promise((resolve) => { answer = resolve; }) });

            const joining = store.getState().autoJoin('room1', 'me');
            store.getState().leave();
            answer('granted');
            await joining;

            expect(getMicrophone).not.toHaveBeenCalled();
            expect(store.getState().status).toBe('off');
        });
    });

    it('takes a fresh session after the socket reconnects', async () => {
        const { store, meshes, realtime } = setUp();
        await store.getState().join('room1', 'me');

        realtime.setState({ connection: 'reconnecting' });
        realtime.setState({ connection: 'open' });
        await flush();

        expect(store.getState().sessionId).toBe('s2');
        expect(meshes[0].isClosed).toBe(true);
        expect(meshes[1].options.mySessionId).toBe('s2');
    });

    it('remembers the players this phone muted', () => {
        const { store, storage } = setUp();
        store.getState().toggleLocalMute('loud');
        expect(store.getState().localMutes).toEqual(new Set(['loud']));
        expect(JSON.parse(storage.getItem('play.voice'))).toEqual({ mutedPlayerIds: ['loud'] });

        store.getState().toggleLocalMute('loud');
        expect(store.getState().localMutes).toEqual(new Set());
    });
});
