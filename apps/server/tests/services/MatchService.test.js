import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { defineActions } from '@play/core';
import { ERROR_CODE, MATCH_STATUS, ROOM_STATUS } from '@play/protocol';
import { climb } from '@play/game-example';
import { nextClimbCommand } from '../support/climbBot.js';
import { TEST_SEED, createLobby, createServiceFixture, startMatch } from '../support/serviceFixture.js';

// Matches through room actions: commands, the command log, snapshots, finishing and rebuilding.

let fixture;
afterEach(async () => {
    await fixture?.close();
    fixture = null;
});

const useMatch = (lobbyOptions = {}) => {
    const lobby = createLobby({ options: { stockSize: 2 }, ...lobbyOptions });
    fixture = lobby.fixture;
    startMatch(lobby);
    const matchId = fixture.repositories.matches.findActiveForRoom(lobby.roomId).id;
    const players = [lobby.host, ...lobby.guests];
    return { ...lobby, matchId, players };
};

const viewOf = (matchId, seat) => {
    return fixture.get('matchService').viewFor(matchId, seat);
};

/** Plays one bot move for whoever's turn it is. Returns the response. */
const playOneMove = ({ roomId, matchId, players }) => {
    for (const [index, player] of players.entries()) {
        const command = nextClimbCommand(viewOf(matchId, index + 1));
        if (command) {
            return fixture.run(player, 'command', roomId, { command });
        }
    }
    throw new Error('Nobody could move');
};

/** Plays until the room leaves 'playing'. Returns the number of commands sent. */
const playToTheEnd = (match) => {
    for (let moves = 1; moves <= 1000; moves += 1) {
        const response = playOneMove(match);
        assert.equal(response.status, 200, JSON.stringify(response.body));
        if (response.body.room.status !== ROOM_STATUS.PLAYING) {
            return moves;
        }
    }
    throw new Error('The match never ended');
};

describe('MatchService', () => {
    it('sets playerId to the caller\'s seat and logs the command', () => {
        const match = useMatch();
        const response = playOneMove(match);

        assert.equal(response.body.seq, 1);
        const [logged] = fixture.repositories.matchCommands.listAfter(match.matchId, 0);
        assert.equal(logged.command.playerId, 1);
        assert.equal(logged.playerId, match.host.playerId);
    });

    it('refuses a game rule violation with COMMAND_REFUSED and the game\'s code, logging nothing', () => {
        const match = useMatch();
        const response = fixture.run(match.guests[0], 'command', match.roomId, { command: { type: 'endTurn' } });

        assert.equal(response.status, 422);
        assert.equal(response.body.code, ERROR_CODE.COMMAND_REFUSED);
        assert.equal(response.body.gameError.code, 'NOT_YOUR_TURN');
        assert.equal(fixture.repositories.matchCommands.listAfter(match.matchId, 0).length, 0);
    });

    it('refuses a command when no match is on', () => {
        const lobby = createLobby();
        fixture = lobby.fixture;
        const response = fixture.run(lobby.host, 'command', lobby.roomId, { command: { type: 'endTurn' } });
        assert.equal(response.body.code, ERROR_CODE.WRONG_STATUS);
    });

    it('finishes the match, records stats and shows the results', () => {
        const match = useMatch();
        playToTheEnd(match);

        const room = fixture.get('roomService').viewOf(match.roomId);
        assert.equal(room.status, ROOM_STATUS.FINISHED);
        assert.equal(room.match.status, MATCH_STATUS.FINISHED);
        assert.equal(room.match.outcome.winners.length, 1);

        const winnerSeat = room.match.outcome.winners[0];
        const winner = match.players[winnerSeat - 1];
        assert.deepEqual(fixture.repositories.stats.listForPlayer(winner.playerId), [
            { playerId: winner.playerId, gameId: 'climb', played: 1, won: 1 },
        ]);

        // The final view stays available for the results screen.
        assert.notEqual(viewOf(match.matchId, 1).outcome, null);
    });

    it('rematch starts a fresh match from the results', () => {
        const match = useMatch();
        playToTheEnd(match);

        const response = fixture.run(match.host, 'rematch', match.roomId);

        assert.equal(response.body.room.status, ROOM_STATUS.PLAYING);
        assert.notEqual(response.body.room.match.id, match.matchId);
    });

    it('writes a snapshot every snapshotEvery commands', () => {
        const match = useMatch({ configOverrides: { snapshotEvery: 2 } });
        playOneMove(match);
        assert.equal(fixture.repositories.matchSnapshots.findLatest(match.matchId), null);

        playOneMove(match);
        const snapshot = fixture.repositories.matchSnapshots.findLatest(match.matchId);
        assert.equal(snapshot.seq, 2);
        assert.equal(snapshot.state.commands.length, 2);
        assert.equal(snapshot.state.gameId, 'climb');
    });

    it('rebuilds a match from the snapshot and the commands after it, to the same views', () => {
        const match = useMatch({ configOverrides: { snapshotEvery: 3 } });
        for (let move = 0; move < 7; move += 1) {
            playOneMove(match);
        }
        const before = [viewOf(match.matchId, 1), viewOf(match.matchId, 2)];

        fixture.get('matchService').forgetLiveMatches();
        const after = [viewOf(match.matchId, 1), viewOf(match.matchId, 2)];

        assert.deepEqual(after, before);
        assert.equal(after[0].commandCount, 7);
    });

    it('abandons a match that no longer replays at boot, sending its room to the lobby', () => {
        const match = useMatch();
        playOneMove(match);
        // A rules change without a version bump: the logged command no longer fits.
        fixture.repositories.matchCommands.update({ matchId: match.matchId, seq: 1 }, { command: { type: 'play', playerId: 1, cardId: 9999 } });
        fixture.get('matchService').forgetLiveMatches();

        const abandonRoom = (roomId) => fixture.get('roomActionRunner').runHandler(
            { access: 'system', allowedStatuses: null, handle: (work) => fixture.get('roomService').abandonMatch(work, 'replay_failed') },
            { caller: { playerId: null, isServerHost: true }, roomId, body: {} },
        );
        const counts = fixture.get('matchService').rebuildActive({ abandonRoom });

        assert.deepEqual(counts, { rebuilt: 0, abandoned: 1 });
        const room = fixture.get('roomService').viewOf(match.roomId);
        assert.equal(room.status, ROOM_STATUS.LOBBY);
        assert.equal(room.match.outcome.reason, 'replay_failed');
    });

    it('refuses to rebuild a match saved under an older rules version', () => {
        const match = useMatch();
        playOneMove(match);
        // The RNG changed in version 2, so a version 1 match would replay to a different deal.
        fixture.repositories.matches.update({ id: match.matchId }, { gameVersion: 1 });
        fixture.get('matchService').forgetLiveMatches();

        assert.equal(viewOf(match.matchId, 1), null);
        const abandoned = [];
        const counts = fixture.get('matchService').rebuildActive({ abandonRoom: (roomId) => abandoned.push(roomId) });
        assert.deepEqual(counts, { rebuilt: 0, abandoned: 1 });
        assert.deepEqual(abandoned, [match.roomId]);
    });

    // Anyone holding the seed can replay the shuffle and see every hidden card.
    it('never puts the match seed in what a player is sent', () => {
        const match = useMatch();
        const started = fixture.get('roomService').viewOf(match.roomId);
        const response = playOneMove(match);

        const sent = [started, response.body, viewOf(match.matchId, 1), viewOf(match.matchId, 2)];
        for (const payload of sent) {
            assert.equal(JSON.stringify(payload).includes(TEST_SEED), false);
        }
    });
});

describe('legal moves in the view', () => {
    // Climb has no legalMoves, so a copy that adds one stands in for a game that does.
    const climbWithMoves = {
        ...climb,
        legalMoves: (state, playerId) => [{ command: { type: 'example' }, seenBy: playerId }],
    };

    const startClimb = (games) => {
        fixture = createServiceFixture({}, { games });
        const host = fixture.addGuest('Host', { isServerHost: true });
        const guest = fixture.addGuest('Guest');
        const { room } = fixture.run(host, 'create', null, { gameId: 'climb', options: { stockSize: 2 } }).body;
        fixture.run(guest, 'join', room.id, { code: room.code });
        startMatch({ fixture, host, guests: [guest], roomId: room.id });
        return fixture.repositories.matches.findActiveForRoom(room.id).id;
    };

    it('lists the moves the game offers that seat', () => {
        const matchId = startClimb([climb]);
        const moves = viewOf(matchId, 1).legalMoves;
        assert.ok(Array.isArray(moves));
        for (const move of moves) {
            assert.equal(typeof move.command.type, 'string');
            assert.equal('playerId' in move.command, false, 'the server sets playerId itself');
        }
    });

    it('is the definition\'s legalMoves for the seat', () => {
        const matchId = startClimb([climbWithMoves]);
        assert.deepEqual(viewOf(matchId, 2).legalMoves, [{ command: { type: 'example' }, seenBy: 2 }]);
    });
});

describe('a game rule that throws', () => {
    // A Climb copy whose play action applies the real move and then throws while `isBroken` is
    // on: a rule bug that fails after it has already changed the state.
    const breakage = { isBroken: false };
    const breakingApply = (realApply) => {
        return (state, command, events) => {
            realApply(state, command, events);
            if (breakage.isBroken) {
                throw new Error('A rule bug, half way through the move');
            }
        };
    };
    const withBreakingPlay = (type) => {
        const action = climb.actions.get(type);
        if (type !== 'play') {
            return action;
        }
        return { ...action, apply: breakingApply(action.apply) };
    };
    const climbThatThrows = {
        ...climb,
        actions: defineActions(climb.actions.types().map(withBreakingPlay)),
    };

    afterEach(() => {
        breakage.isBroken = false;
    });

    it('leaves the live match as the database has it', () => {
        fixture = createServiceFixture({}, { games: [climbThatThrows] });
        const host = fixture.addGuest('Host', { isServerHost: true });
        const guest = fixture.addGuest('Guest');
        const { room } = fixture.run(host, 'create', null, { gameId: 'climb', options: { stockSize: 2 } }).body;
        fixture.run(guest, 'join', room.id, { code: room.code });
        startMatch({ fixture, host, guests: [guest], roomId: room.id });
        const matchId = fixture.repositories.matches.findActiveForRoom(room.id).id;
        const before = [viewOf(matchId, 1), viewOf(matchId, 2)];

        // With the test seed, seat 1 opens with a card the bot plays.
        const command = nextClimbCommand(before[0]);
        assert.equal(command.type, 'play');
        breakage.isBroken = true;
        assert.throws(() => fixture.run(host, 'command', room.id, { command }), /A rule bug/);
        breakage.isBroken = false;

        assert.equal(fixture.repositories.matchCommands.listAfter(matchId, 0).length, 0);
        assert.deepEqual([viewOf(matchId, 1), viewOf(matchId, 2)], before);
        assert.equal(fixture.run(host, 'command', room.id, { command }).status, 200);
    });
});
