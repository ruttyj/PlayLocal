import { ERROR_CODE, LIMITS, MEMBER_ROLE, ROOM_STATUS } from '@play/protocol';
import { ActionError } from '../domain/errors.js';
import { resolveGameOptions } from '../games/gameOptions.js';
import { newId, newRoomCode } from '../lib/random.js';

// The rules of rooms: creating, joining, leaving, choosing a game and its options, getting ready,
// starting and ending matches, and closing. Each change runs inside a room action
// (RoomActionRunner), on its RoomUnitOfWork `work`; matches themselves are MatchService's.

// Codes are random enough that a clash is rare; a few retries make one practically impossible.
const ROOM_CODE_ATTEMPTS = 5;

export class RoomService {
    #repositories;
    #games;
    #matches;
    #presence;
    #voice;
    #allowGuestRooms;
    #roomCodeLength;

    /**
     * `games` is the GameRegistry, `matches` the MatchService, `presence` the PresenceService,
     * `voice` the VoiceService. `allowGuestRooms` lets guests without the host token create
     * rooms; `roomCodeLength` is how many characters a new room's code has.
     */
    constructor({ repositories, games, matches, presence, voice, allowGuestRooms, roomCodeLength = LIMITS.ROOM_CODE_DEFAULT_LENGTH }) {
        this.#repositories = repositories;
        this.#games = games;
        this.#matches = matches;
        this.#presence = presence;
        this.#voice = voice;
        this.#allowGuestRooms = allowGuestRooms;
        this.#roomCodeLength = roomCodeLength;
    }

    // --- Creating and joining -------------------------------------------

    /**
     * Creates a room in the lobby with the caller as its host in seat 1. body: { gameId?, options? }
     * The room's host need not be the server host, nor play on the computer running the server:
     * any guest may host a few open rooms at once, unless guest rooms are turned off.
     */
    create(work, { gameId, options }) {
        if (!work.caller.isServerHost) {
            this.#requireGuestMayHost(work.caller);
        }

        const definition = this.#requireGame(gameId ?? this.#games.defaultGameId());
        const resolvedOptions = this.#requireOptions(definition, options ?? {});
        work.insertRoom({
            id: newId(),
            code: this.#unusedRoomCode(),
            hostPlayerId: work.caller.playerId,
            gameId: definition.id,
            options: resolvedOptions,
            status: ROOM_STATUS.LOBBY,
        });
        work.addMember({ playerId: work.caller.playerId, seat: 1, role: MEMBER_ROLE.HOST });
    }

    /**
     * Seats the caller in the lowest free seat. body: { code }, which must be the room's: the code
     * is the secret that lets someone in. Joining a room you're already in changes nothing, in any
     * status (a reconnecting player); otherwise only in the lobby. During a match the refusal lists
     * the seats whose players are away, since one of them may be the caller's (takeSeat).
     */
    join(work, { code }) {
        this.#requireCode(work, code);
        if (work.findCallerMember()) {
            return;
        }

        if (work.room.status !== ROOM_STATUS.LOBBY) {
            throw this.#lateJoinError(work);
        }
        const members = work.listMembers();
        if (members.length >= LIMITS.ROOM_MAX_MEMBERS) {
            throw new ActionError(409, ERROR_CODE.ROOM_FULL, 'The room is full');
        }
        work.addMember({ playerId: work.caller.playerId, seat: lowestFreeSeat(members), role: MEMBER_ROLE.PLAYER });
    }

    /**
     * Puts the caller in the seat of a player who is away from a match: the way back for someone
     * whose browser lost its sign-in, such as when the server's address changed. body: { code, seat }.
     * The room's code is all it asks for, so only the seat moves (its cards, the host's role, a host
     * mute), never the old guest's sign-in, which would open their other rooms and saved options too.
     */
    takeSeat(work, { code, seat }) {
        this.#requireCode(work, code);
        if (work.findCallerMember()) {
            return;
        }

        const member = work.listMembers().find((candidate) => candidate.seat === seat);
        if (!member) {
            throw new ActionError(404, ERROR_CODE.PLAYER_NOT_FOUND, 'Nobody has that seat');
        }
        if (!this.#isAway(work, member)) {
            throw new ActionError(409, ERROR_CODE.SEAT_IN_USE, `${member.displayName}'s seat is in use`);
        }

        const { playerId } = work.caller;
        // Out first: a room has each seat once.
        work.removeMember(member.playerId);
        work.addMember({ playerId, seat, role: member.role, voiceMuted: member.voiceMuted });
        if (work.room.hostPlayerId === member.playerId) {
            work.updateRoom({ hostPlayerId: playerId });
        }
        this.#matches.moveSeat(work, seat, playerId);
    }

    #requireCode(work, code) {
        if (work.room.code !== code || work.room.status === ROOM_STATUS.CLOSED) {
            throw new ActionError(404, ERROR_CODE.ROOM_NOT_FOUND, 'Room not found');
        }
    }

    /** The 409 for a stranger while a match is on or its results show. */
    #lateJoinError(work) {
        const awaySeats = [];
        for (const member of work.listMembers()) {
            if (this.#isAway(work, member)) {
                awaySeats.push({ seat: member.seat, displayName: member.displayName });
            }
        }

        const { id, status } = work.room;
        if (this.#matches.hasLostSeat(id, work.caller.playerId)) {
            const message = 'Your seat is being played from another device now';
            return new ActionError(409, ERROR_CODE.SEAT_MOVED, message, { status, awaySeats });
        }
        return new ActionError(409, ERROR_CODE.WRONG_STATUS, `Not allowed while the room is ${status}`, { status, awaySeats });
    }

    /** Whether nobody has been on the member's seat for SEAT_FREE_AFTER_MS. */
    #isAway(work, member) {
        const awaySince = this.#presence.awaySince(work.room.id, member.playerId);
        if (awaySince === null) {
            return false;
        }

        // Someone who has only just taken the seat may not have connected yet.
        const since = Math.max(awaySince, Date.parse(member.joinedAt));
        return Date.parse(work.timestamp()) - since >= LIMITS.SEAT_FREE_AFTER_MS;
    }

    #requireGuestMayHost(caller) {
        if (!this.#allowGuestRooms) {
            throw new ActionError(403, ERROR_CODE.NOT_SERVER_HOST, 'Only the host can create rooms');
        }

        const hostedCount = this.#repositories.rooms.countOpenHostedBy(caller.playerId);
        if (hostedCount >= LIMITS.MAX_ROOMS_HOSTED_PER_GUEST) {
            throw new ActionError(
                409,
                ERROR_CODE.TOO_MANY_ROOMS,
                `You already host ${hostedCount} open rooms. Leave one to host another.`,
            );
        }
    }

    /** The id of the open room with this code, or a 404. */
    findOpenRoomIdByCode(code) {
        const room = this.#repositories.rooms.findOpenByCode(code);
        if (!room) {
            throw new ActionError(404, ERROR_CODE.ROOM_NOT_FOUND, 'No open room has that code');
        }
        return room.id;
    }

    // --- Leaving --------------------------------------------------------

    /**
     * The caller leaves. The room goes back to the lobby (a match on is abandoned: it can't go on
     * without them); an empty room closes; a leaving host hands over to the lowest seat.
     */
    leave(work) {
        this.#removeMember(work, work.caller.playerId, 'player_left');
    }

    /** The host removes another member. body: { playerId } */
    kick(work, { playerId }) {
        if (playerId === work.caller.playerId) {
            throw new ActionError(400, ERROR_CODE.BAD_REQUEST, 'Use leave to leave the room yourself');
        }
        work.getMember(playerId);
        this.#removeMember(work, playerId, 'player_kicked');
    }

    #removeMember(work, playerId, reason) {
        this.abandonMatch(work, reason);
        work.removeMember(playerId);

        const remaining = work.listMembers();
        if (remaining.length === 0) {
            this.close(work, 'empty');
            return;
        }
        if (work.room.hostPlayerId === playerId) {
            this.#handOverHost(work, remaining[0]);
        }
    }

    #handOverHost(work, newHost) {
        work.updateMember(newHost.playerId, { role: MEMBER_ROLE.HOST });
        work.updateRoom({ hostPlayerId: newHost.playerId });
    }

    /**
     * Closes the room: any match on is abandoned and everyone is removed from it. A closed room
     * stays in the database as history. `reason` is recorded on an abandoned match.
     */
    close(work, reason) {
        this.#matches.abandonActive(work, reason);
        this.#matches.forgetLatest(work);
        for (const member of work.listMembers()) {
            work.removeMember(member.playerId);
        }
        work.updateRoom({ status: ROOM_STATUS.CLOSED });
    }

    // --- The lobby ------------------------------------------------------

    /** Switches the room to another game, with its default options. body: { gameId } */
    setGame(work, { gameId }) {
        const definition = this.#requireGame(gameId);
        work.updateRoom({ gameId: definition.id, options: structuredClone(definition.defaultOptions) });
        this.#resetReady(work);
    }

    /** Changes some of the game's options; the rest keep their values. body: { options } */
    setOptions(work, { options }) {
        const definition = this.#requireGame(work.room.gameId);
        const resolved = this.#requireOptions(definition, { ...work.room.options, ...options });
        work.updateRoom({ options: resolved });
        this.#resetReady(work);
    }

    /** body: { ready } */
    setReady(work, { ready }) {
        work.updateMember(work.caller.playerId, { ready });
    }

    // --- Matches --------------------------------------------------------

    /**
     * Starts a match: the game must take this many players, and everyone but the host must be
     * ready (the host starting it is their ready).
     */
    start(work) {
        const members = work.listMembers();
        this.#requirePlayerCount(work, members);

        const notReady = members.filter((member) => member.role !== MEMBER_ROLE.HOST && !member.ready);
        if (notReady.length > 0) {
            const names = notReady.map((member) => member.displayName).join(', ');
            throw new ActionError(409, ERROR_CODE.NOT_READY, `Waiting for ${names} to get ready`);
        }
        this.#matches.start(work);
        this.#resetReady(work);
    }

    /** Another match of the same game with the same players, straight from the results. */
    rematch(work) {
        this.#requirePlayerCount(work, work.listMembers());
        this.#matches.start(work);
    }

    /** Back to the lobby, to pick another game. A match still on is abandoned. */
    returnToLobby(work) {
        this.abandonMatch(work, 'returned_to_lobby');
    }

    /** Ends a match still on (recording `reason`) and sends the room back to the lobby. */
    abandonMatch(work, reason) {
        if (work.room.status === ROOM_STATUS.PLAYING) {
            this.#matches.abandonActive(work, reason);
        }
        this.#backToLobby(work);
    }

    /** Sends the caller's game command to the match. body: { command } */
    sendCommand(work, { command }) {
        const member = work.findCallerMember();
        return this.#matches.dispatch(work, member, command);
    }

    // --- Voice chat -----------------------------------------------------

    /**
     * Turns voice chat on or off for the room, or back to the game's default (null). body:
     * { enabled }. Turning it off ends everyone's voice session at once; the room published
     * after the commit shows nobody in voice.
     */
    setVoice(work, { enabled }) {
        work.updateRoom({ voiceEnabled: enabled });
        if (enabled === false) {
            this.#voice.endRoom(work.room.id);
        }
    }

    /** Host-mutes or unmutes a member for the whole room. body: { playerId }; `isMuted` true mutes. */
    setVoiceMute(work, { playerId }, isMuted) {
        if (playerId === work.caller.playerId) {
            throw new ActionError(400, ERROR_CODE.BAD_REQUEST, 'Use your own mic button to mute yourself');
        }
        const member = work.getMember(playerId);
        if (member.voiceMuted !== isMuted) {
            work.updateMember(playerId, { voiceMuted: isMuted });
        }
    }

    /** Whether a member may join the room's voice now: only when the host hasn't turned it off. */
    isVoiceAllowed(roomId) {
        const room = this.#repositories.rooms.get({ id: roomId });
        if (!room) {
            return false;
        }
        return room.status !== ROOM_STATUS.CLOSED && room.voiceEnabled !== false;
    }

    // --- Views ----------------------------------------------------------

    /** The room as its members see it (protocol RoomView), or null when there is no such room. */
    viewOf(roomId) {
        const room = this.#repositories.rooms.get({ id: roomId });
        if (!room) {
            return null;
        }

        const members = [];
        for (const member of this.#repositories.members.listByRoom(roomId)) {
            members.push({
                playerId: member.playerId,
                displayName: member.displayName,
                seat: member.seat,
                role: member.role,
                ready: member.ready,
                online: this.#presence.isOnline(roomId, member.playerId),
                voiceMuted: member.voiceMuted,
            });
        }

        const latestMatch = this.#matches.latestForRoom(roomId);
        let match = null;
        if (latestMatch) {
            match = this.#matches.summaryOf(latestMatch);
        }

        return {
            id: room.id,
            code: room.code,
            status: room.status,
            gameId: room.gameId,
            options: room.options,
            hostPlayerId: room.hostPlayerId,
            version: room.version,
            members,
            match,
            voice: {
                enabled: room.voiceEnabled,
                participants: this.#voice.participants(roomId),
            },
        };
    }

    /** The member's seat in the room, or null when they aren't in it. */
    seatOf(roomId, playerId) {
        const member = this.#repositories.members.get({ roomId, playerId });
        return member?.seat ?? null;
    }

    /** The rooms the caller can see: their own, or every open room for the server host. */
    listFor(caller) {
        if (caller.isServerHost) {
            return this.listOpen();
        }

        const rooms = this.#repositories.rooms.listOpenForPlayer(caller.playerId);
        return rooms.map((room) => this.viewOf(room.id));
    }

    /** Every open room (RoomView[]), for the server host and the launcher. */
    listOpen() {
        const rooms = this.#repositories.rooms.listOpen();
        return rooms.map((room) => this.viewOf(room.id));
    }

    // --- Helpers --------------------------------------------------------

    #requireGame(gameId) {
        const definition = this.#games.get(gameId);
        if (!definition) {
            throw new ActionError(404, ERROR_CODE.UNKNOWN_GAME, `There is no game "${gameId}"`);
        }
        return definition;
    }

    #requireOptions(definition, options) {
        const resolved = resolveGameOptions(definition, options);
        if (!resolved.ok) {
            throw new ActionError(400, ERROR_CODE.BAD_OPTIONS, resolved.message);
        }
        return resolved.options;
    }

    #requirePlayerCount(work, members) {
        const definition = this.#requireGame(work.room.gameId);
        const count = members.length;
        if (count < definition.minPlayers || count > definition.maxPlayers) {
            throw new ActionError(
                409,
                ERROR_CODE.WRONG_PLAYER_COUNT,
                `${definition.name} takes ${definition.minPlayers} to ${definition.maxPlayers} players, not ${count}`,
            );
        }
    }

    #resetReady(work) {
        for (const member of work.listMembers()) {
            if (member.ready) {
                work.updateMember(member.playerId, { ready: false });
            }
        }
    }

    #backToLobby(work) {
        work.updateRoom({ status: ROOM_STATUS.LOBBY });
        this.#resetReady(work);
    }

    #unusedRoomCode() {
        for (let attempt = 0; attempt < ROOM_CODE_ATTEMPTS; attempt += 1) {
            const code = newRoomCode(this.#roomCodeLength);
            if (!this.#repositories.rooms.findOpenByCode(code)) {
                return code;
            }
        }
        throw new Error('Could not find an unused room code');
    }
}

/** The lowest seat number from 1 that no member holds. `members` is in seat order. */
function lowestFreeSeat(members) {
    let seat = 1;
    for (const member of members) {
        if (member.seat !== seat) {
            break;
        }
        seat += 1;
    }
    return seat;
}
