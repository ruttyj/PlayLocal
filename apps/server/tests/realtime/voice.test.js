import crypto from 'node:crypto';
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_CODE, ROOM_ACTION, SERVER_MESSAGE } from '@play/protocol';
import { iceServersFor, turnCredentialFor } from '../../src/http/controllers/VoiceController.js';
import { FakeSocket } from '../support/fakeSockets.js';
import { createLobby } from '../support/serviceFixture.js';

// Voice chat with fake sockets: who is in voice (published in the RoomView), passing offers and
// answers between sessions, and the host's switch and mutes.

let fixture;
afterEach(async () => {
    await fixture?.close();
    fixture = null;
});

const useLobby = (options) => {
    const lobby = createLobby({ guestCount: 2, ...options });
    fixture = lobby.fixture;
    const server = fixture.get('realtimeServer');
    const receive = (socket, message) => server.receive(socket, Buffer.from(JSON.stringify(message)));
    return { ...lobby, server, receive };
};

let requestCounter = 0;

/** Sends voiceJoin from `socket` and returns its `result` message. */
const joinVoice = ({ receive, roomId }, socket) => {
    requestCounter += 1;
    const requestId = `v${requestCounter}`;
    receive(socket, { type: 'voiceJoin', requestId, roomId });
    return socket.sentOfType(SERVER_MESSAGE.RESULT).find((result) => result.requestId === requestId);
};

/** A socket for `caller`, subscribed to the room and in its voice; returns { socket, sessionId }. */
const joinedSocket = (lobby, caller) => {
    const socket = new FakeSocket(caller);
    lobby.receive(socket, { type: 'subscribe', roomId: lobby.roomId });
    const result = joinVoice(lobby, socket);
    assert.equal(result.ok, true);
    return { socket, sessionId: result.body.sessionId };
};

const latestRoom = (socket) => socket.lastOfType(SERVER_MESSAGE.ROOM).room;

const sdpSignal = (kind) => {
    return { kind, sdp: `v=0 ${kind}` };
};

describe('joining and leaving voice', () => {
    it('gives a member a session and shows them in the room\'s voice', () => {
        const lobby = useLobby();
        const watcher = new FakeSocket(lobby.guests[1]);
        lobby.receive(watcher, { type: 'subscribe', roomId: lobby.roomId });

        const { sessionId } = joinedSocket(lobby, lobby.guests[0]);

        const voice = latestRoom(watcher).voice;
        assert.equal(voice.enabled, null);
        assert.deepEqual(voice.participants, [{ playerId: lobby.guests[0].playerId, sessionId }]);
    });

    it('refuses someone who is not in the room', () => {
        const lobby = useLobby();
        const stranger = new FakeSocket(fixture.addGuest('Stranger'));
        const result = joinVoice(lobby, stranger);
        assert.equal(result.ok, false);
        assert.equal(result.error.code, ERROR_CODE.NOT_MEMBER);
    });

    it('ends the session when the player leaves voice or their socket closes', () => {
        const lobby = useLobby();
        const watcher = new FakeSocket(lobby.host);
        lobby.receive(watcher, { type: 'subscribe', roomId: lobby.roomId });
        const first = joinedSocket(lobby, lobby.guests[0]);
        const second = joinedSocket(lobby, lobby.guests[1]);
        assert.equal(latestRoom(watcher).voice.participants.length, 2);

        lobby.receive(first.socket, { type: 'voiceLeave', roomId: lobby.roomId });
        assert.deepEqual(latestRoom(watcher).voice.participants.map((participant) => participant.sessionId), [second.sessionId]);

        lobby.server.disconnect(second.socket);
        assert.deepEqual(latestRoom(watcher).voice.participants, []);
    });

    it('replaces a player\'s session when they join again, and an old tab leaving changes nothing', () => {
        const lobby = useLobby();
        const oldTab = joinedSocket(lobby, lobby.guests[0]);
        const newTab = joinedSocket(lobby, lobby.guests[0]);
        assert.notEqual(newTab.sessionId, oldTab.sessionId);

        lobby.receive(oldTab.socket, { type: 'voiceLeave', roomId: lobby.roomId });
        assert.deepEqual(latestRoom(newTab.socket).voice.participants.map((participant) => participant.sessionId), [newTab.sessionId]);
    });

    it('ends a kicked player\'s session', () => {
        const lobby = useLobby();
        const watcher = new FakeSocket(lobby.host);
        lobby.receive(watcher, { type: 'subscribe', roomId: lobby.roomId });
        joinedSocket(lobby, lobby.guests[0]);

        fixture.run(lobby.host, ROOM_ACTION.KICK, lobby.roomId, { playerId: lobby.guests[0].playerId });
        assert.deepEqual(latestRoom(watcher).voice.participants, []);
    });
});

describe('passing signals', () => {
    it('passes an offer to its session, stamped with who sent it', () => {
        const lobby = useLobby();
        const mia = joinedSocket(lobby, lobby.guests[0]);
        const jo = joinedSocket(lobby, lobby.guests[1]);

        lobby.receive(mia.socket, { type: 'voiceSignal', roomId: lobby.roomId, to: jo.sessionId, signal: sdpSignal('offer') });

        assert.deepEqual(jo.socket.lastOfType(SERVER_MESSAGE.VOICE_SIGNAL), {
            type: SERVER_MESSAGE.VOICE_SIGNAL,
            roomId: lobby.roomId,
            from: mia.sessionId,
            fromPlayerId: lobby.guests[0].playerId,
            signal: sdpSignal('offer'),
        });
        assert.equal(mia.socket.lastOfType(SERVER_MESSAGE.VOICE_SIGNAL), undefined);
    });

    it('drops signals from a socket not in voice, to an unknown session, or to yourself', () => {
        const lobby = useLobby();
        const mia = joinedSocket(lobby, lobby.guests[0]);
        const outsider = new FakeSocket(lobby.guests[1]);

        lobby.receive(outsider, { type: 'voiceSignal', roomId: lobby.roomId, to: mia.sessionId, signal: sdpSignal('offer') });
        lobby.receive(mia.socket, { type: 'voiceSignal', roomId: lobby.roomId, to: 'gone', signal: sdpSignal('offer') });
        lobby.receive(mia.socket, { type: 'voiceSignal', roomId: lobby.roomId, to: mia.sessionId, signal: sdpSignal('offer') });

        assert.equal(mia.socket.lastOfType(SERVER_MESSAGE.VOICE_SIGNAL), undefined);
        assert.equal(outsider.lastOfType(SERVER_MESSAGE.ERROR), undefined);
    });
});

describe('the host\'s voice controls', () => {
    it('turning voice off ends every session and refuses new ones; null follows the game again', () => {
        const lobby = useLobby();
        const mia = joinedSocket(lobby, lobby.guests[0]);

        const off = fixture.run(lobby.host, ROOM_ACTION.SET_VOICE, lobby.roomId, { enabled: false });
        assert.equal(off.status, 200);
        assert.deepEqual(off.body.room.voice, { enabled: false, participants: [] });
        assert.equal(joinVoice(lobby, mia.socket).error.code, ERROR_CODE.VOICE_OFF);

        fixture.run(lobby.host, ROOM_ACTION.SET_VOICE, lobby.roomId, { enabled: null });
        assert.equal(joinVoice(lobby, mia.socket).ok, true);
    });

    it('only lets the host switch voice or mute someone', () => {
        const lobby = useLobby();
        const guest = lobby.guests[0];
        const switched = fixture.run(guest, ROOM_ACTION.SET_VOICE, lobby.roomId, { enabled: false });
        const muted = fixture.run(guest, ROOM_ACTION.VOICE_MUTE, lobby.roomId, { playerId: lobby.guests[1].playerId });
        assert.equal(switched.body.code, ERROR_CODE.NOT_HOST);
        assert.equal(muted.body.code, ERROR_CODE.NOT_HOST);
    });

    it('host-mutes a member for everyone, through other room changes, until the host unmutes them', () => {
        const lobby = useLobby();
        const target = lobby.guests[0].playerId;

        const muted = fixture.run(lobby.host, ROOM_ACTION.VOICE_MUTE, lobby.roomId, { playerId: target });
        const member = muted.body.room.members.find((candidate) => candidate.playerId === target);
        assert.equal(member.voiceMuted, true);

        fixture.run(lobby.host, ROOM_ACTION.SET_GAME, lobby.roomId, { gameId: 'climb' });
        const stillMuted = fixture.get('roomService').viewOf(lobby.roomId).members.find((candidate) => candidate.playerId === target);
        assert.equal(stillMuted.voiceMuted, true);

        const unmuted = fixture.run(lobby.host, ROOM_ACTION.VOICE_UNMUTE, lobby.roomId, { playerId: target });
        assert.equal(unmuted.body.room.members.find((candidate) => candidate.playerId === target).voiceMuted, false);
    });

    it('refuses a host muting themselves or someone not in the room', () => {
        const lobby = useLobby();
        const self = fixture.run(lobby.host, ROOM_ACTION.VOICE_MUTE, lobby.roomId, { playerId: lobby.host.playerId });
        const missing = fixture.run(lobby.host, ROOM_ACTION.VOICE_MUTE, lobby.roomId, { playerId: 'nobody' });
        assert.equal(self.body.code, ERROR_CODE.BAD_REQUEST);
        assert.equal(missing.body.code, ERROR_CODE.PLAYER_NOT_FOUND);
    });

    it('a member who leaves and rejoins comes back unmuted', () => {
        const lobby = useLobby();
        const guest = lobby.guests[0];
        fixture.run(lobby.host, ROOM_ACTION.VOICE_MUTE, lobby.roomId, { playerId: guest.playerId });

        fixture.run(guest, ROOM_ACTION.LEAVE, lobby.roomId);
        const rejoined = fixture.run(guest, ROOM_ACTION.JOIN, lobby.roomId, { code: lobby.code });
        assert.equal(rejoined.body.room.members.find((candidate) => candidate.playerId === guest.playerId).voiceMuted, false);
    });
});

describe('ICE servers', () => {
    const NOW_MS = Date.UTC(2026, 11, 6, 12, 0, 0);

    it('lists the STUN servers alone when there is no TURN relay', () => {
        const iceServers = iceServersFor({ stunUrls: ['stun:a:3478'], turn: null }, 'p1', NOW_MS);
        assert.deepEqual(iceServers, [{ urls: ['stun:a:3478'] }]);
    });

    it('hands out a fixed TURN credential as it is', () => {
        const turn = { urls: ['turn:relay:3478'], username: 'user', credential: 'pass' };
        const iceServers = iceServersFor({ stunUrls: [], turn }, 'p1', NOW_MS);
        assert.deepEqual(iceServers, [{ urls: ['turn:relay:3478'], username: 'user', credential: 'pass' }]);
    });

    it('makes a per-player credential from a TURN secret that expires in 12 hours', () => {
        const { username, credential } = turnCredentialFor({ secret: 's3cret', playerId: 'p1', nowMs: NOW_MS });
        const expiresAt = NOW_MS / 1000 + 12 * 60 * 60;
        assert.equal(username, `${expiresAt}:p1`);
        assert.equal(credential, crypto.createHmac('sha1', 's3cret').update(username).digest('base64'));

        const iceServers = iceServersFor({ stunUrls: ['stun:a'], turn: { urls: ['turns:relay:443'], secret: 's3cret' } }, 'p1', NOW_MS);
        assert.equal(iceServers[1].username, username);
        assert.equal(JSON.stringify(iceServers).includes('s3cret'), false);
    });
});
