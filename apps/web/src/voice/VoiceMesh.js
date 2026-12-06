// The WebRTC side of voice chat: one RTCPeerConnection to each other phone in the room's voice,
// sending this phone's mic and receiving theirs. Audio goes phone to phone; the server only
// passes the offers and answers along (voiceSignal).
//
// Each offer and answer carries every ICE candidate (no trickle ICE): the description is sent
// once gathering finishes, or after ICE_GATHER_LIMIT_MS with what was found by then. That is one
// message each way per pair, which keeps an 8-phone room well inside the server's rate limit.
import { isOfferer } from './voiceLogic.js';

const ICE_GATHER_LIMIT_MS = 3000;
// A connection that fails is offered again by its offerer, this many times, this far apart.
const MAX_RETRIES = 2;
const RETRY_DELAY_MS = 2000;

/** Resolves once `connection` has gathered its ICE candidates, or after `limitMs`. */
function iceGathered(connection, limitMs) {
    if (connection.iceGatheringState === 'complete') {
        return Promise.resolve();
    }

    return new Promise((resolve) => {
        const finish = () => {
            clearTimeout(timer);
            connection.removeEventListener('icegatheringstatechange', check);
            resolve();
        };
        const check = () => {
            if (connection.iceGatheringState === 'complete') {
                finish();
            }
        };
        const timer = setTimeout(finish, limitMs);
        connection.addEventListener('icegatheringstatechange', check);
    });
}

/**
 * A peer: { sessionId, playerId, connection, stream, state, retries, retryTimer }.
 * state is 'connecting' | 'connected' | 'failed'.
 */
function newPeer(sessionId, playerId) {
    return { sessionId, playerId, connection: null, stream: null, state: 'connecting', retries: 0, retryTimer: null };
}

export class VoiceMesh {
    #mySessionId;
    #localStream;
    #iceServers;
    #sendSignal;
    #onChange;
    #createConnection;
    #iceGatherLimitMs;
    // sessionId -> peer
    #peers = new Map();
    #isClosed = false;

    /**
     * options:
     *   mySessionId        this phone's voice session
     *   localStream        the mic's MediaStream (its tracks are sent to every peer)
     *   iceServers         RTCIceServer[] from GET /api/voice/ice-servers
     *   sendSignal(to, signal)   sends { kind, sdp } to session `to`
     *   onChange()         after any peer is added, removed, connects, fails or gets a stream
     *   createConnection(config) makes an RTCPeerConnection (tests pass a fake)
     *   iceGatherLimitMs   how long to wait for ICE candidates (tests shorten it)
     */
    constructor({
        mySessionId,
        localStream,
        iceServers,
        sendSignal,
        onChange = () => {},
        createConnection = (config) => new RTCPeerConnection(config),
        iceGatherLimitMs = ICE_GATHER_LIMIT_MS,
    }) {
        this.#mySessionId = mySessionId;
        this.#localStream = localStream;
        this.#iceServers = iceServers;
        this.#sendSignal = sendSignal;
        this.#onChange = onChange;
        this.#createConnection = createConnection;
        this.#iceGatherLimitMs = iceGatherLimitMs;
    }

    /** [{ sessionId, playerId, stream, state }] for every peer, in the order they were added. */
    peers() {
        const peers = [];
        for (const peer of this.#peers.values()) {
            peers.push({ sessionId: peer.sessionId, playerId: peer.playerId, stream: peer.stream, state: peer.state });
        }
        return peers;
    }

    // --- Who to connect to ------------------------------------------------

    /**
     * Matches the peers to `sessions` ([{ playerId, sessionId }], everyone else in voice): new
     * sessions get a connection (offered by whichever side isOfferer picks; the other waits for
     * its offer), and sessions that are gone are closed.
     */
    syncPeers(sessions) {
        if (this.#isClosed) {
            return;
        }

        const wanted = new Set(sessions.map((session) => session.sessionId));
        let isChanged = false;
        for (const sessionId of [...this.#peers.keys()]) {
            if (!wanted.has(sessionId)) {
                this.#removePeer(sessionId);
                isChanged = true;
            }
        }

        for (const { playerId, sessionId } of sessions) {
            if (this.#peers.has(sessionId)) {
                continue;
            }
            const peer = newPeer(sessionId, playerId);
            this.#peers.set(sessionId, peer);
            isChanged = true;
            if (isOfferer(this.#mySessionId, sessionId)) {
                this.#offer(peer);
            }
        }

        if (isChanged) {
            this.#onChange();
        }
    }

    // --- Signals ------------------------------------------------------------

    /** Handles a voiceSignal message from the server: { from, fromPlayerId, signal }. */
    async handleSignal({ from, fromPlayerId, signal }) {
        if (this.#isClosed) {
            return;
        }
        if (signal.kind === 'offer') {
            await this.#answer(from, fromPlayerId, signal.sdp);
            return;
        }

        const peer = this.#peers.get(from);
        if (!peer?.connection || peer.connection.signalingState !== 'have-local-offer') {
            return;
        }
        try {
            await peer.connection.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
        } catch {
            this.#markFailed(peer);
        }
    }

    // --- The mic --------------------------------------------------------------

    /** Sends the mic or silence. A disabled track sends silence, so nothing is renegotiated. */
    setMicEnabled(isEnabled) {
        for (const track of this.#localStream.getAudioTracks()) {
            track.enabled = isEnabled;
        }
    }

    /** Closes every connection. The mic stream is the caller's to stop. */
    close() {
        this.#isClosed = true;
        for (const sessionId of [...this.#peers.keys()]) {
            this.#removePeer(sessionId);
        }
    }

    // --- Connections --------------------------------------------------------

    #connect(peer) {
        const connection = this.#createConnection({ iceServers: this.#iceServers });
        peer.connection = connection;
        peer.stream = null;
        peer.state = 'connecting';

        for (const track of this.#localStream.getTracks()) {
            connection.addTrack(track, this.#localStream);
        }
        connection.addEventListener('track', (event) => {
            if (peer.connection !== connection) {
                return;
            }
            peer.stream = event.streams[0] ?? new MediaStream([event.track]);
            this.#onChange();
        });
        connection.addEventListener('connectionstatechange', () => this.#handleStateChange(peer, connection));
        return connection;
    }

    async #offer(peer) {
        if (this.#isClosed || !this.#peers.has(peer.sessionId)) {
            return;
        }
        const connection = this.#connect(peer);
        try {
            const offer = await connection.createOffer();
            await connection.setLocalDescription(offer);
            await iceGathered(connection, this.#iceGatherLimitMs);
            if (peer.connection !== connection || this.#isClosed) {
                return;
            }
            this.#sendSignal(peer.sessionId, { kind: 'offer', sdp: connection.localDescription.sdp });
        } catch {
            this.#markFailed(peer);
        }
    }

    // An offer for a session already connected (its offerer retrying) replaces that connection.
    async #answer(sessionId, playerId, sdp) {
        let peer = this.#peers.get(sessionId);
        if (!peer) {
            // The offer can beat the room snapshot that lists its sender.
            peer = newPeer(sessionId, playerId);
            this.#peers.set(sessionId, peer);
        }
        peer.connection?.close();
        const connection = this.#connect(peer);
        this.#onChange();

        try {
            await connection.setRemoteDescription({ type: 'offer', sdp });
            const answer = await connection.createAnswer();
            await connection.setLocalDescription(answer);
            await iceGathered(connection, this.#iceGatherLimitMs);
            if (peer.connection !== connection || this.#isClosed) {
                return;
            }
            this.#sendSignal(sessionId, { kind: 'answer', sdp: connection.localDescription.sdp });
        } catch {
            this.#markFailed(peer);
        }
    }

    #handleStateChange(peer, connection) {
        if (peer.connection !== connection) {
            return;
        }
        if (connection.connectionState === 'connected') {
            peer.state = 'connected';
            peer.retries = 0;
            this.#onChange();
            return;
        }
        if (connection.connectionState === 'failed') {
            this.#markFailed(peer);
        }
    }

    // A failed connection is offered afresh by its offerer a couple of times; after that, or on
    // the answering side, it stays 'failed' for the UI to say so.
    #markFailed(peer) {
        if (!this.#peers.has(peer.sessionId)) {
            return;
        }

        const canRetry = isOfferer(this.#mySessionId, peer.sessionId) && peer.retries < MAX_RETRIES;
        if (canRetry) {
            peer.retries += 1;
            peer.state = 'connecting';
            peer.connection?.close();
            peer.retryTimer = setTimeout(() => this.#offer(peer), RETRY_DELAY_MS);
        } else {
            peer.state = 'failed';
        }
        this.#onChange();
    }

    #removePeer(sessionId) {
        const peer = this.#peers.get(sessionId);
        clearTimeout(peer.retryTimer);
        peer.connection?.close();
        this.#peers.delete(sessionId);
    }
}
