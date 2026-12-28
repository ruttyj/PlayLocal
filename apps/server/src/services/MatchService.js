import { GameRuntime } from '@play/core';
import { ERROR_CODE, MATCH_STATUS, ROOM_STATUS } from '@play/protocol';
import { ActionError } from '../domain/errors.js';
import { resolveGameOptions } from '../games/gameOptions.js';
import { newId, newSeed as randomSeed } from '../lib/random.js';

// Matches: starting one, sending it commands, ending it, and rebuilding it after a restart. The
// server talks to a game only through GameRuntime and the game's definition.
//
// A match is event-sourced: the matches row holds how it was set up (game, version, seed, options,
// seats) and match_commands every accepted command. The live GameRuntime is kept in memory and
// rebuilt by replaying them. Inside a match a player's id is their seat number, so a seat can
// change hands without the game noticing.
//
// Snapshots: core's state holds class instances and the seeded RNG, with no way to serialise and
// restore it, so a snapshot cannot be the live state. Every `snapshotEvery` commands the runtime's
// save() (seed + commands so far) is written instead; rebuilding reads the latest snapshot and
// the commands after it, then replays from the seed. That is still a full replay: true state
// snapshots need core to grow serialise/restore.

/**
 * The complete commands this seat may send now, annotated for the client (core's legalMoves).
 * The server sets a command's playerId from the sender's seat and refuses one that carries its
 * own, so it is left out here: the client can send any move's command exactly as given.
 */
function legalMovesFor(live, seat) {
    return live.runtime.legalMoves(seat).map(withoutPlayerId);
}

function withoutPlayerId(move) {
    const { playerId, ...command } = move.command;
    return { ...move, command };
}

/** A match's seat entry once `playerId` has taken it over; it remembers who had it before. */
function handOver(entry, playerId) {
    const everyoneBefore = [...(entry.formerPlayerIds ?? []), entry.playerId];
    return {
        seat: entry.seat,
        playerId,
        formerPlayerIds: everyoneBefore.filter((formerId) => formerId !== playerId),
    };
}

export class MatchService {
    // matchId -> { runtime, definition, commandCount }
    #live = new Map();
    #repositories;
    #games;
    #snapshotEvery;
    #logger;
    #newSeed;

    /**
     * `games` is the GameRegistry; `snapshotEvery` how many commands between snapshots.
     * `newSeed()` gives each new match its seed (random; tests pass a fixed one).
     */
    constructor({ repositories, games, snapshotEvery, logger, newSeed = randomSeed }) {
        this.#repositories = repositories;
        this.#games = games;
        this.#snapshotEvery = snapshotEvery;
        this.#logger = logger;
        this.#newSeed = newSeed;
    }

    // --- Starting -------------------------------------------------------

    /**
     * Starts a match of the room's game with every member, seated by seat number, and moves the
     * room to playing. The caller has checked the player count. Runs inside a room action.
     */
    start(work) {
        const definition = this.#definitionFor(work.room.gameId);
        const playerCount = work.listMembers().length;
        const resolved = resolveGameOptions(definition, work.room.options, { playerCount });
        if (!resolved.ok) {
            throw new ActionError(409, ERROR_CODE.BAD_OPTIONS, resolved.message);
        }

        this.forgetLatest(work);
        const seats = work.listMembers().map((member) => ({ seat: member.seat, playerId: member.playerId }));
        const runtime = GameRuntime.create(definition, {
            players: seats.map((entry) => entry.seat),
            options: resolved.options,
            seed: this.#newSeed(),
        });
        const saved = runtime.save();

        const match = this.#repositories.matches.insert({
            id: newId(),
            roomId: work.room.id,
            gameId: definition.id,
            gameVersion: definition.version,
            seed: String(saved.seed),
            options: saved.options,
            seats,
            status: MATCH_STATUS.ACTIVE,
            startedAt: work.timestamp(),
            endedAt: null,
            outcome: null,
        });
        this.#keepLive(work, match.id, { runtime, definition, commandCount: 0 });

        work.updateRoom({ status: ROOM_STATUS.PLAYING });
        work.queueMatchUpdate(match.id, []);
        return match;
    }

    // --- Seats ----------------------------------------------------------

    /** Gives a seat of the room's latest match to another guest, who gets its cards and its result. */
    moveSeat(work, seat, playerId) {
        const match = this.latestForRoom(work.room.id);
        // The order stays as it was: a replay reads the turn order from it.
        const seats = match.seats.map((entry) => (entry.seat === seat ? handOver(entry, playerId) : entry));
        this.#repositories.matches.update({ id: match.id }, { seats });
    }

    /** Whether another guest has taken over a seat this player had in the room's latest match. */
    hasLostSeat(roomId, playerId) {
        const seats = this.latestForRoom(roomId)?.seats ?? [];
        return seats.some((entry) => entry.formerPlayerIds?.includes(playerId));
    }

    // --- Commands -------------------------------------------------------

    /**
     * Sends one game command from `member` to the room's active match. The command was checked
     * with the protocol's validateGameCommand; its playerId is set here to the member's seat.
     * A refused command throws a 422 COMMAND_REFUSED carrying the game's error. Runs inside a room
     * action. Returns { seq }: the command's number in the match.
     */
    dispatch(work, member, command) {
        const match = this.#requireActiveMatch(work.room.id);
        const live = this.#liveMatch(match);

        const seatedCommand = { ...command, playerId: member.seat };
        const result = this.#dispatchOrForget(match, live, seatedCommand);
        if (!result.ok) {
            throw new ActionError(422, ERROR_CODE.COMMAND_REFUSED, result.error.message, { gameError: result.error });
        }

        // The runtime changed before the database did; if the transaction rolls back, forget it
        // so the next use replays from what was committed.
        work.onRollback(() => this.#live.delete(match.id));
        live.commandCount += 1;
        this.#recordCommand(work, match, live, member, seatedCommand);

        const outcome = live.runtime.outcome();
        if (outcome !== null) {
            this.#finish(work, match, outcome);
        }
        work.queueMatchUpdate(match.id, result.events);
        return { seq: live.commandCount };
    }

    // A game rule that throws (a bug, or a phase guard giving up) can do so after it has already
    // changed the live state, and nothing was stored for it. Forgetting the runtime makes the next
    // use replay from the committed commands, so memory and the database never disagree. A
    // refused command changes nothing, so it keeps the runtime.
    #dispatchOrForget(match, live, seatedCommand) {
        try {
            return live.runtime.dispatch(seatedCommand);
        } catch (error) {
            this.#live.delete(match.id);
            throw error;
        }
    }

    // Stored the way the runtime logs it (a JSON copy, playerId = seat), so a replay sends the
    // runtime exactly what it accepted.
    #recordCommand(work, match, live, member, seatedCommand) {
        this.#repositories.matchCommands.insert({
            matchId: match.id,
            seq: live.commandCount,
            playerId: member.playerId,
            command: seatedCommand,
            createdAt: work.timestamp(),
        });

        if (live.commandCount % this.#snapshotEvery === 0) {
            const state = live.runtime.save();
            this.#repositories.matchSnapshots.insert({ matchId: match.id, seq: live.commandCount, state });
        }
    }

    // --- Ending ---------------------------------------------------------

    /** Records the result and the players' stats, and shows the results in the room. */
    #finish(work, match, outcome) {
        this.#repositories.matches.update({ id: match.id }, {
            status: MATCH_STATUS.FINISHED,
            endedAt: work.timestamp(),
            outcome,
        });

        for (const entry of match.seats) {
            const didWin = outcome.winners.includes(entry.seat);
            this.#repositories.stats.recordResult(entry.playerId, match.gameId, didWin);
        }
        work.updateRoom({ status: ROOM_STATUS.FINISHED });
    }

    /**
     * Ends the room's active match early, if there is one (a player left or was kicked, the host
     * went back to the lobby, the room closed). Nobody wins and no stats are recorded. The caller
     * decides the room's next status.
     */
    abandonActive(work, reason) {
        const match = this.#repositories.matches.findActiveForRoom(work.room.id);
        if (!match) {
            return;
        }

        this.#repositories.matches.update({ id: match.id }, {
            status: MATCH_STATUS.ABANDONED,
            endedAt: work.timestamp(),
            outcome: { winners: [], reason },
        });
        this.#forget(work, match.id);
    }

    /**
     * Drops the runtime of the room's latest match from memory (it is only kept for the results
     * screen). Called when a new match starts and when the room closes.
     */
    forgetLatest(work) {
        const latest = this.#repositories.matches.findLatestForRoom(work.room.id);
        if (latest) {
            this.#forget(work, latest.id);
        }
    }

    // --- Views ----------------------------------------------------------

    /**
     * The match as `seat` sees it (protocol MatchUpdate), with `events` redacted for that seat. A
     * finished match still has its final view, for the results screen. Null when there is no such
     * match or it can't be rebuilt.
     */
    viewFor(matchId, seat, events = []) {
        const match = this.#repositories.matches.get({ id: matchId });
        if (!match) {
            return null;
        }

        let live;
        try {
            live = this.#liveMatch(match);
        } catch (error) {
            this.#logger.error(`Match ${matchId} could not be rebuilt for a view`, error);
            return null;
        }
        const update = {
            matchId,
            gameId: match.gameId,
            seat,
            events: live.definition.redactEvents(events, seat),
            view: live.runtime.view(seat),
            legalActions: live.runtime.legalActions(seat),
            outcome: live.runtime.outcome(),
            commandCount: live.commandCount,
        };

        update.legalMoves = legalMovesFor(live, seat);
        return update;
    }

    /** The match as the room shows it (protocol MatchSummary). */
    summaryOf(match) {
        return {
            id: match.id,
            gameId: match.gameId,
            status: match.status,
            seats: match.seats.map(({ seat, playerId }) => ({ seat, playerId })),
            outcome: match.outcome,
        };
    }

    /** The match's seats as a Map of playerId -> seat (empty when there is no such match). */
    seatsOf(matchId) {
        const match = this.#repositories.matches.get({ id: matchId });
        const seats = new Map();
        for (const entry of match?.seats ?? []) {
            seats.set(entry.playerId, entry.seat);
        }
        return seats;
    }

    /** The room's latest match, or null. */
    latestForRoom(roomId) {
        return this.#repositories.matches.findLatestForRoom(roomId);
    }

    // --- Rebuilding -----------------------------------------------------

    /**
     * Rebuilds every active match from the database (at boot). A match that no longer replays
     * (its game is gone or its rules version changed) is abandoned and its room sent back to the
     * lobby, so the room stays usable. Returns { rebuilt, abandoned } counts.
     */
    rebuildActive({ abandonRoom }) {
        let rebuilt = 0;
        let abandoned = 0;
        for (const match of this.#repositories.matches.listActive()) {
            try {
                this.#liveMatch(match);
                rebuilt += 1;
            } catch (error) {
                this.#logger.error(`Match ${match.id} could not be rebuilt; abandoning it`, error);
                abandonRoom(match.roomId);
                abandoned += 1;
            }
        }
        return { rebuilt, abandoned };
    }

    /** Drops every live runtime (tests use it to prove a match rebuilds from the database). */
    forgetLiveMatches() {
        this.#live.clear();
    }

    // --- Helpers --------------------------------------------------------

    #definitionFor(gameId) {
        const definition = this.#games.get(gameId);
        if (!definition) {
            throw new ActionError(409, ERROR_CODE.UNKNOWN_GAME, `This server doesn't have the game "${gameId}"`);
        }
        return definition;
    }

    #requireActiveMatch(roomId) {
        const match = this.#repositories.matches.findActiveForRoom(roomId);
        if (!match) {
            throw new ActionError(409, ERROR_CODE.NO_ACTIVE_MATCH, 'There is no match on in this room');
        }
        return match;
    }

    #keepLive(work, matchId, live) {
        this.#live.set(matchId, live);
        work.onRollback(() => this.#live.delete(matchId));
    }

    // Drops a runtime from memory, putting it back if the action rolls back.
    #forget(work, matchId) {
        const live = this.#live.get(matchId);
        if (!live) {
            return;
        }

        this.#live.delete(matchId);
        work.onRollback(() => this.#live.set(matchId, live));
    }

    /** The live runtime for `match`, replaying it from the database the first time. */
    #liveMatch(match) {
        let live = this.#live.get(match.id);
        if (!live) {
            live = this.#replay(match);
            this.#live.set(match.id, live);
        }
        return live;
    }

    /** Rebuilds the runtime: the latest snapshot's save, plus the commands after it. Throws if it doesn't replay. */
    #replay(match) {
        const definition = this.#definitionFor(match.gameId);
        const snapshot = this.#repositories.matchSnapshots.findLatest(match.id);

        let save = {
            gameId: match.gameId,
            version: match.gameVersion,
            options: match.options,
            seed: match.seed,
            players: match.seats.map((entry) => entry.seat),
            commands: [],
        };
        let afterSeq = 0;
        if (snapshot) {
            save = snapshot.state;
            afterSeq = snapshot.seq;
        }

        const tail = this.#repositories.matchCommands.listAfter(match.id, afterSeq);
        const commands = [...save.commands, ...tail.map((row) => row.command)];
        const runtime = GameRuntime.load(definition, { ...save, commands });
        return { runtime, definition, commandCount: commands.length };
    }
}
