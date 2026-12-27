import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_CODE, ROOM_STATUS, SERVER_MESSAGE } from '@play/protocol';
import { isAllowedOrigin } from '../../src/realtime/RealtimeServer.js';
import { FakeSocket } from '../support/fakeSockets.js';
import { createLobby, startMatch } from '../support/serviceFixture.js';

// The realtime layer with fake sockets: messages go in through RealtimeServer.receive, and what
// RoomChannels publishes is read off each socket.

let fixture;
afterEach(async () => {
    await fixture?.close();
    fixture = null;
});

const useLobby = (options) => {
    const lobby = createLobby(options);
    fixture = lobby.fixture;
    const server = fixture.get('realtimeServer');
    const receive = (socket, message) => server.receive(socket, Buffer.from(JSON.stringify(message)));
    return { ...lobby, server, receive };
};

const subscribe = ({ receive, roomId }, socket, position = {}) => {
    receive(socket, { type: 'subscribe', roomId, ...position });
};

describe('RealtimeServer.receive', () => {
    it('answers ping with pong', () => {
        const { receive, host } = useLobby();
        const socket = new FakeSocket(host);
        receive(socket, { type: 'ping' });
        assert.deepEqual(socket.sent, [{ type: SERVER_MESSAGE.PONG }]);
    });

    it('refuses messages that are not JSON or not valid, echoing a requestId', () => {
        const { server, receive, host } = useLobby();
        const socket = new FakeSocket(host);

        server.receive(socket, Buffer.from('{nope'));
        receive(socket, { type: 'command', requestId: 'r1', roomId: 'x', command: { type: 'play', playerId: 3 } });

        const errors = socket.sentOfType(SERVER_MESSAGE.ERROR);
        assert.equal(errors.length, 2);
        assert.equal(errors[0].code, ERROR_CODE.BAD_REQUEST);
        assert.equal(errors[1].requestId, 'r1');
    });

    it('rate-limits a socket that floods', () => {
        const { receive, host } = useLobby();
        const socket = new FakeSocket(host);
        for (let index = 0; index < 50; index += 1) {
            receive(socket, { type: 'ping' });
        }
        assert.equal(socket.sentOfType(SERVER_MESSAGE.PONG).length, 40);
        assert.equal(socket.lastOfType(SERVER_MESSAGE.ERROR).code, ERROR_CODE.RATE_LIMITED);
    });

    it('takes its rate limit from the config', () => {
        const { receive, host } = useLobby({ configOverrides: { realtimeRateLimit: { limit: 100, windowMs: 1000 } } });
        const socket = new FakeSocket(host);
        for (let index = 0; index < 50; index += 1) {
            receive(socket, { type: 'ping' });
        }
        assert.equal(socket.sentOfType(SERVER_MESSAGE.PONG).length, 50);
    });
});

describe('isAllowedOrigin', () => {
    const PUBLIC_URL = 'https://x.trycloudflare.com';

    it('lets a request with no Origin through (not a browser page)', () => {
        assert.equal(isAllowedOrigin(undefined, 'localhost:7100', null), true);
    });

    it('accepts the same host and the public URL', () => {
        assert.equal(isAllowedOrigin('http://localhost:7100', 'localhost:7100', null), true);
        assert.equal(isAllowedOrigin('https://x.trycloudflare.com', 'localhost:7100', PUBLIC_URL), true);
    });

    it('refuses another site, another port, a stale public URL and junk', () => {
        assert.equal(isAllowedOrigin('https://evil.example', 'localhost:7100', PUBLIC_URL), false);
        assert.equal(isAllowedOrigin('http://localhost:9999', 'localhost:7100', null), false);
        assert.equal(isAllowedOrigin('https://x.trycloudflare.com', 'localhost:7100', null), false);
        assert.equal(isAllowedOrigin('null', 'localhost:7100', PUBLIC_URL), false);
    });
});

describe('subscribing', () => {
    it('sends subscribed, then the room; the player shows online to everyone', () => {
        const lobby = useLobby();
        const hostSocket = new FakeSocket(lobby.host);
        const guestSocket = new FakeSocket(lobby.guests[0]);
        subscribe(lobby, hostSocket);
        subscribe(lobby, guestSocket);

        const [subscribed, room] = guestSocket.sent;
        assert.equal(subscribed.type, SERVER_MESSAGE.SUBSCRIBED);
        assert.equal(subscribed.epoch, 'test-epoch');
        assert.equal(room.type, SERVER_MESSAGE.ROOM);

        const latest = hostSocket.lastOfType(SERVER_MESSAGE.ROOM);
        assert.deepEqual(latest.room.members.map((member) => member.online), [true, true]);
    });

    it('refuses a socket whose player is not in the room', () => {
        const lobby = useLobby();
        const stranger = new FakeSocket(fixture.addGuest('Stranger'));
        subscribe(lobby, stranger);
        assert.equal(stranger.lastOfType(SERVER_MESSAGE.ERROR).code, ERROR_CODE.NOT_MEMBER);
    });

    it('sends resync when the client missed messages or the server restarted', () => {
        const lobby = useLobby();
        const socket = new FakeSocket(lobby.host);
        subscribe(lobby, socket);
        const { seq } = socket.lastOfType(SERVER_MESSAGE.ROOM);

        const upToDate = new FakeSocket(lobby.host);
        subscribe(lobby, upToDate, { epoch: 'test-epoch', lastSeq: seq });
        assert.equal(upToDate.sentOfType(SERVER_MESSAGE.RESYNC).length, 0);

        const behind = new FakeSocket(lobby.host);
        subscribe(lobby, behind, { epoch: 'test-epoch', lastSeq: 0 });
        assert.equal(behind.sentOfType(SERVER_MESSAGE.RESYNC).length, 1);

        const otherBoot = new FakeSocket(lobby.host);
        subscribe(lobby, otherBoot, { epoch: 'old-epoch', lastSeq: seq });
        assert.equal(otherBoot.sentOfType(SERVER_MESSAGE.RESYNC).length, 1);
    });

    it('a closed socket takes its player offline', () => {
        const lobby = useLobby();
        const hostSocket = new FakeSocket(lobby.host);
        const guestSocket = new FakeSocket(lobby.guests[0]);
        subscribe(lobby, hostSocket);
        subscribe(lobby, guestSocket);

        lobby.server.disconnect(guestSocket);

        const latest = hostSocket.lastOfType(SERVER_MESSAGE.ROOM);
        assert.deepEqual(latest.room.members.map((member) => member.online), [true, false]);
    });
});

describe('publishing', () => {
    it('numbers each room message one after another', () => {
        const lobby = useLobby();
        const socket = new FakeSocket(lobby.host);
        subscribe(lobby, socket);
        const before = socket.lastOfType(SERVER_MESSAGE.ROOM).seq;

        lobby.receive(socket, { type: 'action', requestId: 'a', roomId: lobby.roomId, name: 'setOptions', body: { options: { stockSize: 3 } } });
        const after = socket.lastOfType(SERVER_MESSAGE.ROOM);

        assert.equal(after.seq, before + 1);
        assert.deepEqual(after.room.options, { stockSize: 3 });
        assert.equal(socket.lastOfType(SERVER_MESSAGE.RESULT).ok, true);
    });

    it('sends each seat its own view of the match, with the other hand hidden', () => {
        const lobby = useLobby();
        const hostSocket = new FakeSocket(lobby.host);
        const guestSocket = new FakeSocket(lobby.guests[0]);
        subscribe(lobby, hostSocket);
        subscribe(lobby, guestSocket);

        startMatch(lobby);

        const hostMatch = hostSocket.lastOfType(SERVER_MESSAGE.MATCH).match;
        const guestMatch = guestSocket.lastOfType(SERVER_MESSAGE.MATCH).match;
        assert.equal(hostMatch.seat, 1);
        assert.equal(guestMatch.seat, 2);
        assert.equal(hostMatch.view.zones['hand:1'].cards.length, 3);
        assert.deepEqual(guestMatch.view.zones['hand:1'], { count: 3 });
        assert.deepEqual(hostMatch.legalActions, ['play', 'endTurn']);
        assert.deepEqual(guestMatch.legalActions, []);
    });

    it('a command over realtime is answered with result, after the match update', () => {
        const lobby = useLobby();
        const hostSocket = new FakeSocket(lobby.host);
        subscribe(lobby, hostSocket);
        startMatch(lobby);
        hostSocket.clear();

        lobby.receive(hostSocket, { type: 'command', requestId: 'c1', roomId: lobby.roomId, command: { type: 'endTurn' } });

        const types = hostSocket.sent.map((message) => message.type);
        assert.deepEqual(types, [SERVER_MESSAGE.ROOM, SERVER_MESSAGE.MATCH, SERVER_MESSAGE.RESULT]);
        const result = hostSocket.sent[2];
        assert.equal(result.requestId, 'c1');
        assert.equal(result.ok, true);
        assert.equal(result.body.seq, 1);
    });

    it('a refused command comes back as a failed result', () => {
        const lobby = useLobby();
        const guestSocket = new FakeSocket(lobby.guests[0]);
        subscribe(lobby, guestSocket);
        startMatch(lobby);

        lobby.receive(guestSocket, { type: 'command', requestId: 'c2', roomId: lobby.roomId, command: { type: 'endTurn' } });

        const result = guestSocket.lastOfType(SERVER_MESSAGE.RESULT);
        assert.equal(result.ok, false);
        assert.equal(result.error.code, ERROR_CODE.COMMAND_REFUSED);
        assert.equal(result.error.gameError.code, 'NOT_YOUR_TURN');
    });

    it('a kicked player\'s sockets are told and stop hearing the room', () => {
        const lobby = useLobby();
        const guestSocket = new FakeSocket(lobby.guests[0]);
        subscribe(lobby, guestSocket);
        guestSocket.clear();

        fixture.run(lobby.host, 'kick', lobby.roomId, { playerId: lobby.guests[0].playerId });

        assert.deepEqual(guestSocket.sent, [{ type: SERVER_MESSAGE.REMOVED, roomId: lobby.roomId }]);
        assert.equal(guestSocket.rooms.size, 0);
    });
});

describe('one player on two devices', () => {
    it('either can play and both hear it; closing one leaves the player online in their seat', () => {
        const lobby = useLobby();
        const computer = new FakeSocket(lobby.host);
        const phone = new FakeSocket(lobby.host);
        const opponent = new FakeSocket(lobby.guests[0]);
        for (const socket of [computer, phone, opponent]) {
            subscribe(lobby, socket);
        }
        startMatch(lobby);
        const endTurn = (socket) => {
            lobby.receive(socket, { type: 'command', requestId: 'c', roomId: lobby.roomId, command: { type: 'endTurn' } });
            assert.equal(socket.lastOfType(SERVER_MESSAGE.RESULT).ok, true);
        };

        endTurn(phone);
        for (const socket of [computer, phone]) {
            const { match } = socket.lastOfType(SERVER_MESSAGE.MATCH);
            assert.equal(match.seat, 1);
            assert.equal(match.commandCount, 1);
        }

        lobby.server.disconnect(computer);
        endTurn(opponent);
        const { room } = opponent.lastOfType(SERVER_MESSAGE.ROOM);
        assert.deepEqual(room.members.map((member) => member.online), [true, true]);
        assert.equal(phone.lastOfType(SERVER_MESSAGE.MATCH).match.commandCount, 2);
        endTurn(phone);

        lobby.server.disconnect(phone);
        const afterBoth = opponent.lastOfType(SERVER_MESSAGE.ROOM).room;
        assert.deepEqual(afterBoth.members.map((member) => member.online), [false, true]);
    });
});

describe('sequence numbers', () => {
    it('are kept while the room is open, even with nobody subscribed, and let go when it closes', () => {
        const lobby = useLobby();
        const channels = fixture.get('roomChannels');
        const hostSocket = new FakeSocket(lobby.host);
        subscribe(lobby, hostSocket);

        lobby.server.disconnect(hostSocket);
        assert.equal(channels.isNumbering(lobby.roomId), true);

        subscribe(lobby, new FakeSocket(lobby.host));
        fixture.run(lobby.guests[0], 'leave', lobby.roomId);
        fixture.run(lobby.host, 'leave', lobby.roomId);
        assert.equal(fixture.get('roomService').viewOf(lobby.roomId).status, ROOM_STATUS.CLOSED);
        assert.equal(channels.isNumbering(lobby.roomId), false);
    });
});
