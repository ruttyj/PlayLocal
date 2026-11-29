import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MATCH_STATUS, ROOM_STATUS } from '@play/protocol';
import { FakeSocket } from '../support/fakeSockets.js';
import { createLobby, startMatch } from '../support/serviceFixture.js';

const HOUR_MS = 60 * 60 * 1000;

let fixture;
afterEach(async () => {
    await fixture?.close();
    fixture = null;
});

describe('RoomSweeper', () => {
    it('closes a room idle past the limit with nobody online, abandoning its match', () => {
        const lobby = createLobby();
        fixture = lobby.fixture;
        startMatch(lobby);

        fixture.advance(30 * 60 * 1000);
        assert.deepEqual(fixture.get('roomSweeper').sweep(), []);

        fixture.advance(HOUR_MS);
        assert.deepEqual(fixture.get('roomSweeper').sweep(), [lobby.roomId]);

        const room = fixture.get('roomService').viewOf(lobby.roomId);
        assert.equal(room.status, ROOM_STATUS.CLOSED);
        assert.equal(room.members.length, 0);
        assert.equal(room.match.status, MATCH_STATUS.ABANDONED);
        assert.equal(room.match.outcome.reason, 'stale');
    });

    it('leaves a room alone while someone is online', () => {
        const lobby = createLobby();
        fixture = lobby.fixture;
        const socket = new FakeSocket(lobby.host);
        fixture.get('roomChannels').subscribe(socket, lobby.roomId, { epoch: null, lastSeq: null });

        fixture.advance(2 * HOUR_MS);
        assert.deepEqual(fixture.get('roomSweeper').sweep(), []);

        fixture.get('roomChannels').unsubscribe(socket, lobby.roomId);
        assert.deepEqual(fixture.get('roomSweeper').sweep(), [lobby.roomId]);
    });

    it('does nothing when the sweep is off', () => {
        const lobby = createLobby({ configOverrides: { staleRoomMaxIdleMs: null } });
        fixture = lobby.fixture;
        fixture.advance(1000 * HOUR_MS);
        assert.deepEqual(fixture.get('roomSweeper').sweep(), []);
    });
});
