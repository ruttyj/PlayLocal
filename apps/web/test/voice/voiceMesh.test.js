import { describe, expect, it } from 'vitest';
import { VoiceMesh } from '@/voice/VoiceMesh.js';

// The mesh with fake peer connections: who offers, who answers, and what happens as connections
// come and go. No real WebRTC: jsdom has none.

class FakeConnection {
    constructor(config) {
        this.config = config;
        this.listeners = new Map();
        this.tracks = [];
        this.signalingState = 'stable';
        this.iceGatheringState = 'complete';
        this.connectionState = 'new';
        this.localDescription = null;
        this.remoteDescription = null;
        this.isClosed = false;
    }

    addEventListener(type, listener) {
        const listeners = this.listeners.get(type) ?? [];
        listeners.push(listener);
        this.listeners.set(type, listeners);
    }

    removeEventListener(type, listener) {
        this.listeners.set(type, (this.listeners.get(type) ?? []).filter((each) => each !== listener));
    }

    emit(type, event = {}) {
        for (const listener of this.listeners.get(type) ?? []) {
            listener(event);
        }
    }

    addTrack(track) {
        this.tracks.push(track);
    }

    async createOffer() {
        return { type: 'offer', sdp: 'offer-sdp' };
    }

    async createAnswer() {
        return { type: 'answer', sdp: 'answer-sdp' };
    }

    async setLocalDescription(description) {
        this.localDescription = description;
        this.signalingState = description.type === 'offer' ? 'have-local-offer' : 'stable';
    }

    async setRemoteDescription(description) {
        this.remoteDescription = description;
        this.signalingState = description.type === 'offer' ? 'have-remote-offer' : 'stable';
    }

    setConnectionState(state) {
        this.connectionState = state;
        this.emit('connectionstatechange');
    }

    close() {
        this.isClosed = true;
    }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function setUp(mySessionId = 'm') {
    const micTrack = { kind: 'audio', enabled: true };
    const localStream = { getTracks: () => [micTrack], getAudioTracks: () => [micTrack] };
    const connections = [];
    const signals = [];
    let changes = 0;
    const mesh = new VoiceMesh({
        mySessionId,
        localStream,
        iceServers: [{ urls: ['stun:test'] }],
        sendSignal: (to, signal) => signals.push({ to, signal }),
        onChange: () => {
            changes += 1;
        },
        createConnection: (config) => {
            const connection = new FakeConnection(config);
            connections.push(connection);
            return connection;
        },
        iceGatherLimitMs: 10,
    });
    return { mesh, micTrack, connections, signals, changeCount: () => changes };
}

describe('VoiceMesh', () => {
    it('offers to sessions with a larger id and waits for an offer from smaller ones', async () => {
        const { mesh, connections, signals } = setUp('m');
        mesh.syncPeers([
            { playerId: 'pa', sessionId: 'a' },
            { playerId: 'pz', sessionId: 'z' },
        ]);
        await flush();

        expect(connections).toHaveLength(1);
        expect(connections[0].config).toEqual({ iceServers: [{ urls: ['stun:test'] }] });
        expect(signals).toEqual([{ to: 'z', signal: { kind: 'offer', sdp: 'offer-sdp' } }]);
        expect(mesh.peers().map((peer) => [peer.sessionId, peer.state])).toEqual([['a', 'connecting'], ['z', 'connecting']]);
    });

    it('answers an offer, even from a session the room hasn\'t listed yet', async () => {
        const { mesh, connections, signals } = setUp('m');
        await mesh.handleSignal({ from: 'a', fromPlayerId: 'pa', signal: { kind: 'offer', sdp: 'their-offer' } });

        expect(connections[0].remoteDescription).toEqual({ type: 'offer', sdp: 'their-offer' });
        expect(connections[0].tracks).toHaveLength(1);
        expect(signals).toEqual([{ to: 'a', signal: { kind: 'answer', sdp: 'answer-sdp' } }]);
        expect(mesh.peers()[0].playerId).toBe('pa');
    });

    it('takes the answer to its own offer, and ignores an answer it never asked for', async () => {
        const { mesh, connections } = setUp('m');
        mesh.syncPeers([{ playerId: 'pz', sessionId: 'z' }]);
        await flush();

        await mesh.handleSignal({ from: 'z', fromPlayerId: 'pz', signal: { kind: 'answer', sdp: 'their-answer' } });
        expect(connections[0].remoteDescription).toEqual({ type: 'answer', sdp: 'their-answer' });

        await mesh.handleSignal({ from: 'q', fromPlayerId: 'pq', signal: { kind: 'answer', sdp: 'stray' } });
        expect(mesh.peers()).toHaveLength(1);
    });

    it('keeps the remote stream, marks a peer connected, and closes peers who leave', async () => {
        const { mesh, connections, changeCount } = setUp('m');
        mesh.syncPeers([{ playerId: 'pz', sessionId: 'z' }]);
        await flush();

        const stream = { id: 'remote' };
        connections[0].emit('track', { streams: [stream] });
        connections[0].setConnectionState('connected');
        expect(mesh.peers()[0]).toMatchObject({ stream, state: 'connected' });
        expect(changeCount()).toBeGreaterThanOrEqual(3);

        mesh.syncPeers([]);
        expect(connections[0].isClosed).toBe(true);
        expect(mesh.peers()).toEqual([]);
    });

    it('shows a failed connection as failed on the answering side', async () => {
        const { mesh, connections } = setUp('m');
        await mesh.handleSignal({ from: 'a', fromPlayerId: 'pa', signal: { kind: 'offer', sdp: 'their-offer' } });

        connections[0].setConnectionState('failed');
        expect(mesh.peers()[0].state).toBe('failed');
    });

    it('mutes by disabling the mic track, and closes everything at the end', async () => {
        const { mesh, micTrack, connections } = setUp('m');
        mesh.setMicEnabled(false);
        expect(micTrack.enabled).toBe(false);
        mesh.setMicEnabled(true);
        expect(micTrack.enabled).toBe(true);

        mesh.syncPeers([{ playerId: 'pz', sessionId: 'z' }]);
        await flush();
        mesh.close();
        expect(connections[0].isClosed).toBe(true);
        mesh.syncPeers([{ playerId: 'py', sessionId: 'y' }]);
        expect(mesh.peers()).toEqual([]);
    });
});
