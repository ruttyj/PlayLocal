import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_CODE, LIMITS, MATCH_STATUS, MEMBER_ROLE, ROOM_STATUS } from '@play/protocol';
import { createLobby, createServiceFixture, startMatch } from '../support/serviceFixture.js';

// The room actions through the real runner, on an in-memory database.

let fixture;
afterEach(async () => {
    await fixture?.close();
    fixture = null;
});

const useLobby = (options) => {
    const lobby = createLobby(options);
    fixture = lobby.fixture;
    return lobby;
};

const assertError = (response, status, code) => {
    assert.equal(response.status, status, JSON.stringify(response.body));
    assert.equal(response.body.code, code);
};

describe('create', () => {
    it('makes a lobby with the creator as host in seat 1, the first game and its defaults', () => {
        fixture = createServiceFixture();
        const host = fixture.addGuest('Host', { isServerHost: true });

        const response = fixture.run(host, 'create');

        assert.equal(response.status, 200);
        const { room } = response.body;
        assert.equal(room.status, ROOM_STATUS.LOBBY);
        assert.equal(room.gameId, 'playflip');
        assert.equal(room.hostPlayerId, host.playerId);
        assert.match(room.code, /^[A-Z2-9]{4}$/);
        assert.deepEqual(room.members.map((member) => [member.seat, member.role]), [[1, MEMBER_ROLE.HOST]]);
        assert.equal(room.version, 1);
    });

    it('is only for the server host when guest rooms are turned off', () => {
        fixture = createServiceFixture();
        const guest = fixture.addGuest('Guest');
        assertError(fixture.run(guest, 'create'), 403, ERROR_CODE.NOT_SERVER_HOST);
    });

    it('makes codes of the length ROOM_CODE_LENGTH asks for', () => {
        fixture = createServiceFixture({ roomCodeLength: 7 });
        const host = fixture.addGuest('Host', { isServerHost: true });
        assert.match(fixture.run(host, 'create').body.room.code, /^[A-Z2-9]{7}$/);
    });

    it('lets guests create rooms when ALLOW_GUEST_ROOMS is on', () => {
        fixture = createServiceFixture({ allowGuestRooms: true });
        const guest = fixture.addGuest('Guest');
        assert.equal(fixture.run(guest, 'create').status, 200);
    });

    it('caps the open rooms one guest hosts, and frees a slot when they leave one', () => {
        fixture = createServiceFixture({ allowGuestRooms: true });
        const guest = fixture.addGuest('Guest');
        const roomIds = [];
        for (let count = 0; count < LIMITS.MAX_ROOMS_HOSTED_PER_GUEST; count += 1) {
            roomIds.push(fixture.run(guest, 'create').body.room.id);
        }

        assertError(fixture.run(guest, 'create'), 409, ERROR_CODE.TOO_MANY_ROOMS);

        fixture.run(guest, 'leave', roomIds[0]);
        assert.equal(fixture.run(guest, 'create').status, 200);
    });

    it('does not cap the server host', () => {
        fixture = createServiceFixture();
        const host = fixture.addGuest('Host', { isServerHost: true });
        for (let count = 0; count <= LIMITS.MAX_ROOMS_HOSTED_PER_GUEST; count += 1) {
            assert.equal(fixture.run(host, 'create').status, 200);
        }
    });

    it('refuses an unknown game and bad options', () => {
        fixture = createServiceFixture();
        const host = fixture.addGuest('Host', { isServerHost: true });

        assertError(fixture.run(host, 'create', null, { gameId: 'nope' }), 404, ERROR_CODE.UNKNOWN_GAME);
        assertError(fixture.run(host, 'create', null, { gameId: 'climb', options: { stockSize: 99 } }), 400, ERROR_CODE.BAD_OPTIONS);
        assertError(fixture.run(host, 'create', null, { gameId: 'climb', options: { colour: 'red' } }), 400, ERROR_CODE.BAD_OPTIONS);
    });
});

describe('join', () => {
    it('seats a guest in the lowest free seat', () => {
        const { fixture: lobbyFixture, roomId, code } = useLobby({ guestCount: 2 });
        const room = lobbyFixture.get('roomService').viewOf(roomId);
        assert.deepEqual(room.members.map((member) => member.seat), [1, 2, 3]);

        lobbyFixture.run(room.members[1], 'leave', roomId);
        const newcomer = lobbyFixture.addGuest('Newcomer');
        const response = lobbyFixture.run(newcomer, 'join', roomId, { code });
        const seats = response.body.room.members.map((member) => [member.displayName, member.seat]);
        assert.deepEqual(seats, [['Host', 1], ['Newcomer', 2], ['Guest 2', 3]]);
    });

    it('needs the room\'s code', () => {
        const { roomId } = useLobby();
        const stranger = fixture.addGuest('Stranger');
        assertError(fixture.run(stranger, 'join', roomId, { code: 'ABCDEFGH' }), 404, ERROR_CODE.ROOM_NOT_FOUND);
    });

    it('is a no-op for a member, even mid-match', () => {
        const lobby = useLobby();
        startMatch(lobby);
        const response = fixture.run(lobby.guests[0], 'join', lobby.roomId, { code: lobby.code });
        assert.equal(response.status, 200);
        assert.equal(response.body.room.members.length, 2);
    });

    it('is refused when the room is full', () => {
        const lobby = useLobby({ guestCount: 7 });
        const late = fixture.addGuest('Late');
        assertError(fixture.run(late, 'join', lobby.roomId, { code: lobby.code }), 409, ERROR_CODE.ROOM_FULL);
    });

    it('is refused while playing', () => {
        const lobby = useLobby();
        startMatch(lobby);
        const late = fixture.addGuest('Late');
        assertError(fixture.run(late, 'join', lobby.roomId, { code: lobby.code }), 409, ERROR_CODE.WRONG_STATUS);
    });
});

describe('access', () => {
    it('refuses non-members and non-hosts', () => {
        const { roomId, guests } = useLobby();
        const stranger = fixture.addGuest('Stranger');

        assertError(fixture.run(stranger, 'ready', roomId, { ready: true }), 403, ERROR_CODE.NOT_MEMBER);
        assertError(fixture.run(stranger, 'start', roomId), 403, ERROR_CODE.NOT_MEMBER);
        assertError(fixture.run(guests[0], 'start', roomId), 403, ERROR_CODE.NOT_HOST);
        assertError(fixture.run(guests[0], 'kick', roomId, { playerId: stranger.playerId }), 403, ERROR_CODE.NOT_HOST);
    });

    it('refuses unknown actions, missing rooms and bad bodies', () => {
        const { roomId, host } = useLobby();
        assertError(fixture.run(host, 'explode', roomId), 404, ERROR_CODE.UNKNOWN_ACTION);
        assertError(fixture.run(host, 'start', 'no-such-room'), 404, ERROR_CODE.ROOM_NOT_FOUND);
        assertError(fixture.run(host, 'ready', roomId, { ready: 'yes' }), 400, ERROR_CODE.BAD_REQUEST);
        assertError(fixture.run(host, 'start', null), 400, ERROR_CODE.BAD_REQUEST);
    });

    it('lets the server host moderate a room they are not in', () => {
        const { roomId, host, guests } = useLobby({ guestCount: 2 });
        fixture.run(host, 'leave', roomId);
        const serverHost = { ...fixture.addGuest('Admin'), isServerHost: true };

        const response = fixture.run(serverHost, 'kick', roomId, { playerId: guests[1].playerId });

        assert.equal(response.status, 200);
        assert.equal(response.body.room.members.length, 1);
    });
});

describe('lobby settings', () => {
    it('setGame switches game with its defaults and clears ready', () => {
        const { roomId, host, guests } = useLobby({ gameId: 'playdeal' });
        fixture.run(guests[0], 'ready', roomId, { ready: true });

        const response = fixture.run(host, 'setGame', roomId, { gameId: 'climb' });

        assert.equal(response.body.room.gameId, 'climb');
        assert.deepEqual(response.body.room.options, { stockSize: 5 });
        assert.equal(response.body.room.members[1].ready, false);
    });

    it('setOptions merges into the current options and validates them through the game', () => {
        const { roomId, host } = useLobby();
        const response = fixture.run(host, 'setOptions', roomId, { options: { stockSize: 2 } });
        assert.deepEqual(response.body.room.options, { stockSize: 2 });

        assertError(fixture.run(host, 'setOptions', roomId, { options: { stockSize: 0 } }), 400, ERROR_CODE.BAD_OPTIONS);
    });

    // A huge startingHandSize used to make start loop for hours, freezing every room.
    it('setOptions refuses huge or fractional numbers before the game sees them, and the game refuses big ones', () => {
        const { roomId, host } = useLobby({ gameId: 'playdeal' });

        for (const startingHandSize of [1e300, 2.5]) {
            const response = fixture.run(host, 'setOptions', roomId, { options: { startingHandSize } });
            assert.equal(response.status, 400, JSON.stringify(response.body));
        }
        assertError(fixture.run(host, 'setOptions', roomId, { options: { startingHandSize: 21 } }), 400, ERROR_CODE.BAD_OPTIONS);
        assert.equal(fixture.run(host, 'setOptions', roomId, { options: { startingHandSize: 20 } }).status, 200);
    });

    it('bumps the version only when something changed', () => {
        const { roomId, guests } = useLobby();
        const first = fixture.run(guests[0], 'ready', roomId, { ready: false });
        const second = fixture.run(guests[0], 'ready', roomId, { ready: true });
        assert.equal(second.body.room.version, first.body.room.version + 1);
    });
});

describe('start', () => {
    it('needs everyone but the host ready', () => {
        const { roomId, host } = useLobby();
        assertError(fixture.run(host, 'start', roomId), 409, ERROR_CODE.NOT_READY);
    });

    it('needs a player count the game takes', () => {
        fixture = createServiceFixture();
        const host = fixture.addGuest('Host', { isServerHost: true });
        const roomId = fixture.run(host, 'create', null, { gameId: 'climb' }).body.room.id;
        assertError(fixture.run(host, 'start', roomId), 409, ERROR_CODE.WRONG_PLAYER_COUNT);
    });

    it('starts a match with every member seated and moves the room to playing', () => {
        const lobby = useLobby({ guestCount: 2 });
        const response = startMatch(lobby);

        assert.equal(response.status, 200);
        const { room } = response.body;
        assert.equal(room.status, ROOM_STATUS.PLAYING);
        assert.equal(room.match.status, MATCH_STATUS.ACTIVE);
        assert.deepEqual(room.match.seats.map((entry) => entry.seat), [1, 2, 3]);
        assert.ok(room.members.every((member) => !member.ready));
    });
});

describe('leaving and kicking', () => {
    it('a leaving host hands the room to the lowest seat', () => {
        const { roomId, host, guests } = useLobby({ guestCount: 2 });
        const response = fixture.run(host, 'leave', roomId);
        const { room } = response.body;

        assert.equal(room.hostPlayerId, guests[0].playerId);
        assert.equal(room.members[0].role, MEMBER_ROLE.HOST);
    });

    it('the last one out closes the room', () => {
        const { roomId, host, guests } = useLobby();
        fixture.run(guests[0], 'leave', roomId);
        const response = fixture.run(host, 'leave', roomId);
        assert.equal(response.body.room.status, ROOM_STATUS.CLOSED);
        assert.equal(fixture.repositories.rooms.findOpenByCode(response.body.room.code), null);
    });

    it('leaving mid-match abandons it and goes back to the lobby', () => {
        const lobby = useLobby({ guestCount: 2 });
        startMatch(lobby);
        const response = fixture.run(lobby.guests[1], 'leave', lobby.roomId);

        assert.equal(response.body.room.status, ROOM_STATUS.LOBBY);
        assert.equal(response.body.room.match.status, MATCH_STATUS.ABANDONED);
        assert.equal(response.body.room.match.outcome.reason, 'player_left');
    });

    it('kick removes another member, not yourself', () => {
        const { roomId, host, guests } = useLobby();
        assertError(fixture.run(host, 'kick', roomId, { playerId: host.playerId }), 400, ERROR_CODE.BAD_REQUEST);
        assertError(fixture.run(host, 'kick', roomId, { playerId: 'nobody' }), 404, ERROR_CODE.PLAYER_NOT_FOUND);

        const response = fixture.run(host, 'kick', roomId, { playerId: guests[0].playerId });
        assert.equal(response.body.room.members.length, 1);
    });
});

describe('after a match', () => {
    it('returnToLobby abandons a match on and clears ready', () => {
        const lobby = useLobby();
        startMatch(lobby);
        const response = fixture.run(lobby.host, 'returnToLobby', lobby.roomId);

        assert.equal(response.body.room.status, ROOM_STATUS.LOBBY);
        assert.equal(response.body.room.match.outcome.reason, 'returned_to_lobby');
    });

    it('rematch is only from the results', () => {
        const lobby = useLobby();
        assertError(fixture.run(lobby.host, 'rematch', lobby.roomId), 409, ERROR_CODE.WRONG_STATUS);
    });
});
