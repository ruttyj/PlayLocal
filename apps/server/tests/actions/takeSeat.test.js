import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_CODE, LIMITS, MEMBER_ROLE, ROOM_STATUS, SERVER_MESSAGE } from '@play/protocol';
import { nextClimbCommand } from '../support/climbBot.js';
import { FakeSocket } from '../support/fakeSockets.js';
import { nextPlaySkipCommand } from '../support/playSkipBot.js';
import { createLobby, startMatch } from '../support/serviceFixture.js';

// Taking the seat of a player who is away from a match: the way back for someone whose browser lost
// its sign-in. A player here is online only once connect() gave them a socket on the room.

const { SEAT_FREE_AFTER_MS } = LIMITS;

let fixture;
afterEach(async () => {
    await fixture?.close();
    fixture = null;
});

// --- Helpers --------------------------------------------------------------

/** A Climb match that has just started, with nobody online: the host in seat 1, then the guests. */
const useMatch = (lobbyOptions = {}) => {
    const lobby = createLobby({ options: { stockSize: 2 }, ...lobbyOptions });
    fixture = lobby.fixture;
    startMatch(lobby);
    return lobby;
};

const join = ({ roomId, code }, caller) => fixture.run(caller, 'join', roomId, { code });
const takeSeat = ({ roomId, code }, caller, seat) => fixture.run(caller, 'takeSeat', roomId, { code, seat });

const connect = ({ roomId }, caller) => {
    const socket = new FakeSocket(caller);
    fixture.get('realtimeServer').receive(socket, Buffer.from(JSON.stringify({ type: 'subscribe', roomId })));
    return socket;
};

const disconnect = (socket) => fixture.get('realtimeServer').disconnect(socket);

/** The match as the server shows it to a seat. */
const updateFor = ({ roomId }, seat) => {
    const matches = fixture.get('matchService');
    return matches.viewFor(matches.latestForRoom(roomId).id, seat);
};

const send = ({ roomId }, caller, command) => {
    const response = fixture.run(caller, 'command', roomId, { command });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    return response.body.room;
};

/** Makes the move `chooseCommand` picks for whoever can move. `players` is in seat order. */
const playOneMove = (match, players, chooseCommand = nextClimbCommand) => {
    for (const [index, player] of players.entries()) {
        const command = chooseCommand(updateFor(match, index + 1));
        if (command) {
            return { index, command, room: send(match, player, command) };
        }
    }
    throw new Error('Nobody could move');
};

const playToTheEnd = (match, players) => {
    for (let moves = 0; moves < 100; moves += 1) {
        const { room } = playOneMove(match, players);
        if (room.status !== ROOM_STATUS.PLAYING) {
            return room;
        }
    }
    throw new Error('The match never ended');
};

const assertError = (response, status, code) => {
    assert.equal(response.status, status, JSON.stringify(response.body));
    assert.equal(response.body.code, code);
};

// --- Tests ----------------------------------------------------------------

describe('joining a room whose match is on', () => {
    it('is refused with the seats whose players have been away for a while', () => {
        const match = useMatch({ guestCount: 2 });
        const stranger = fixture.addGuest('Stranger');
        connect(match, match.guests[0]);
        assert.deepEqual(join(match, stranger).body.awaySeats, []);

        fixture.advance(SEAT_FREE_AFTER_MS);
        const refused = join(match, stranger);

        assertError(refused, 409, ERROR_CODE.WRONG_STATUS);
        assert.equal(refused.body.status, ROOM_STATUS.PLAYING);
        assert.deepEqual(refused.body.awaySeats, [
            { seat: 1, displayName: 'Host' },
            { seat: 3, displayName: 'Guest 2' },
        ]);
    });
});

describe('takeSeat', () => {
    it('gives the caller the seat and its cards, and everyone hears it', () => {
        const match = useMatch();
        const hostSocket = connect(match, match.host);
        const oldSocket = connect(match, match.guests[0]);
        const cards = oldSocket.lastOfType(SERVER_MESSAGE.MATCH).match.view.zones['hand:2'];
        disconnect(oldSocket);
        fixture.advance(SEAT_FREE_AFTER_MS);

        const newcomer = fixture.addGuest('Newcomer');
        const { status, body } = takeSeat(match, newcomer, 2);

        assert.equal(status, 200);
        assert.deepEqual(body.room.members.map((member) => member.displayName), ['Host', 'Newcomer']);
        assert.deepEqual(body.room.match.seats, [
            { seat: 1, playerId: match.host.playerId },
            { seat: 2, playerId: newcomer.playerId },
        ]);
        assert.deepEqual(hostSocket.lastOfType(SERVER_MESSAGE.ROOM).room.match.seats, body.room.match.seats);

        const update = connect(match, newcomer).lastOfType(SERVER_MESSAGE.MATCH).match;
        assert.equal(update.seat, 2);
        assert.deepEqual(update.view.zones['hand:2'], cards);
    });

    it('locks the old guest out of the seat, and tells them it moved', () => {
        const match = useMatch();
        const [guest] = match.guests;
        fixture.advance(SEAT_FREE_AFTER_MS);
        takeSeat(match, fixture.addGuest('Newcomer'), 2);

        const socket = connect(match, guest);
        assert.equal(socket.lastOfType(SERVER_MESSAGE.ERROR).code, ERROR_CODE.SEAT_MOVED);
        assert.equal(socket.lastOfType(SERVER_MESSAGE.MATCH), undefined);
        assertError(join(match, guest), 409, ERROR_CODE.SEAT_MOVED);
        const command = fixture.run(guest, 'command', match.roomId, { command: { type: 'endTurn' } });
        assertError(command, 403, ERROR_CODE.NOT_MEMBER);

        // They can have it back the same way.
        fixture.advance(SEAT_FREE_AFTER_MS);
        assert.equal(takeSeat(match, guest, 2).status, 200);
        assert.equal(connect(match, guest).lastOfType(SERVER_MESSAGE.MATCH).match.seat, 2);
    });

    it('leaves a seat alone while its player is connected, or only just gone', () => {
        const match = useMatch();
        const newcomer = fixture.addGuest('Newcomer');
        const socket = connect(match, match.guests[0]);
        fixture.advance(SEAT_FREE_AFTER_MS);
        assertError(takeSeat(match, newcomer, 2), 409, ERROR_CODE.SEAT_IN_USE);

        disconnect(socket);
        fixture.advance(SEAT_FREE_AFTER_MS - 1);
        assertError(takeSeat(match, newcomer, 2), 409, ERROR_CODE.SEAT_IN_USE);

        fixture.advance(1);
        assert.equal(takeSeat(match, newcomer, 2).status, 200);
    });

    it('leaves a seat alone that someone has just taken, before they connect', () => {
        const match = useMatch();
        fixture.advance(SEAT_FREE_AFTER_MS);
        assert.equal(takeSeat(match, fixture.addGuest('First'), 2).status, 200);
        assertError(takeSeat(match, fixture.addGuest('Second'), 2), 409, ERROR_CODE.SEAT_IN_USE);
    });

    it('moves the host\'s role and a host mute with the seat', () => {
        const match = useMatch();
        fixture.run(match.host, 'voiceMute', match.roomId, { playerId: match.guests[0].playerId });
        fixture.advance(SEAT_FREE_AFTER_MS);
        const newHost = fixture.addGuest('New host');

        takeSeat(match, newHost, 1);
        const { room } = takeSeat(match, fixture.addGuest('New guest'), 2).body;

        assert.equal(room.hostPlayerId, newHost.playerId);
        assert.deepEqual(room.members.map((member) => [member.role, member.voiceMuted]), [
            [MEMBER_ROLE.HOST, false],
            [MEMBER_ROLE.PLAYER, true],
        ]);
        assert.equal(fixture.run(newHost, 'returnToLobby', match.roomId).status, 200);
    });

    it('is refused for an empty seat, a wrong code and a room in the lobby', () => {
        const lobby = createLobby();
        fixture = lobby.fixture;
        const stranger = fixture.addGuest('Stranger');
        fixture.advance(SEAT_FREE_AFTER_MS);
        assertError(takeSeat(lobby, stranger, 2), 409, ERROR_CODE.WRONG_STATUS);

        startMatch(lobby);
        fixture.advance(SEAT_FREE_AFTER_MS);
        assertError(takeSeat(lobby, stranger, 3), 404, ERROR_CODE.PLAYER_NOT_FOUND);
        assertError(takeSeat({ ...lobby, code: 'ABCDEFGH' }, stranger, 2), 404, ERROR_CODE.ROOM_NOT_FOUND);
    });

    it('changes nothing for someone who has a seat', () => {
        const match = useMatch();
        fixture.advance(SEAT_FREE_AFTER_MS);
        const { status, body } = takeSeat(match, match.guests[0], 1);
        assert.equal(status, 200);
        assert.deepEqual(body.room.members.map((member) => member.displayName), ['Host', 'Guest 1']);
    });
});

describe('a match whose seat changed hands', () => {
    it('plays on from the stored match to the new guest\'s result, and into a rematch', () => {
        const match = useMatch();
        const [guest] = match.guests;
        playOneMove(match, [match.host, guest]);
        fixture.advance(SEAT_FREE_AFTER_MS);
        const newcomer = fixture.addGuest('Newcomer');
        takeSeat(match, newcomer, 2);
        fixture.get('matchService').forgetLiveMatches();

        const finished = playToTheEnd(match, [match.host, newcomer]);

        assert.equal(finished.status, ROOM_STATUS.FINISHED);
        assert.equal(fixture.repositories.stats.listForPlayer(newcomer.playerId)[0].played, 1);
        assert.deepEqual(fixture.repositories.stats.listForPlayer(guest.playerId), []);

        // The results lock people out as well, so a seat can be taken from there too.
        const newHost = fixture.addGuest('New host');
        assert.equal(takeSeat(match, newHost, 1).status, 200);
        assert.equal(fixture.run(newHost, 'rematch', match.roomId).body.room.status, ROOM_STATUS.PLAYING);
    });

    it('keeps an open undo request waiting for that seat', () => {
        const match = useMatch({ gameId: 'playskip', options: { stockSize: 5 } });
        const players = [match.host, match.guests[0]];
        let before;
        let move;
        do {
            before = updateFor(match, 1).view.buildPiles;
            move = playOneMove(match, players, nextPlaySkipCommand);
        } while (move.command.type !== 'playCard');
        send(match, players[move.index], { type: 'askUndo' });

        fixture.advance(SEAT_FREE_AFTER_MS);
        const askedSeat = move.index === 0 ? 2 : 1;
        const newcomer = fixture.addGuest('Newcomer');
        takeSeat(match, newcomer, askedSeat);

        const update = connect(match, newcomer).lastOfType(SERVER_MESSAGE.MATCH).match;
        const approval = update.legalMoves.find(({ command }) => command.type === 'answerUndo' && command.approve);
        send(match, newcomer, approval.command);
        assert.deepEqual(updateFor(match, 1).view.buildPiles, before);
    });
});
