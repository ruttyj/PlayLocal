import { ERROR_CODE, ROOM_ACTION, validateRoomCode } from '@play/protocol';
import { ActionError, fromCheckFailure } from '../../domain/errors.js';
import { Controller } from './Controller.js';

// /api/rooms (every route needs a caller):
//   GET  /                          the caller's open rooms (every open room for the server host)
//   POST /                          create a room: { gameId?, options? }
//   POST /join                      join by code: { code }
//   POST /take-seat                 carry on in the seat of a player who is away: { code, seat }
//   GET  /:roomId                   the room (RoomView), for members and the server host
//   GET  /:roomId/match             the room's latest match as the caller's seat sees it
//   POST /:roomId/actions/:name     run a room action (ROOM_ACTION) with the JSON body

export class RoomsController extends Controller {
    #runner;
    #rooms;
    #matches;

    /** `runner` is the RoomActionRunner, `rooms` the RoomService, `matches` the MatchService. */
    constructor({ runner, rooms, matches }) {
        super();
        this.#runner = runner;
        this.#rooms = rooms;
        this.#matches = matches;
    }

    routes(router) {
        router.get('/', (req, res) => {
            res.json({ rooms: this.#rooms.listFor(req.caller) });
        });
        router.post('/', (req, res) => {
            this.#run(req, res, ROOM_ACTION.CREATE, null, req.body);
        });
        router.post('/join', (req, res) => {
            this.#runByCode(req, res, ROOM_ACTION.JOIN);
        });
        router.post('/take-seat', (req, res) => {
            this.#runByCode(req, res, ROOM_ACTION.TAKE_SEAT);
        });
        router.get('/:roomId', (req, res) => {
            res.json({ room: this.#readableRoom(req.caller, req.params.roomId) });
        });
        router.get('/:roomId/match', (req, res) => {
            res.json({ match: this.#callersMatch(req.caller, req.params.roomId) });
        });
        router.post('/:roomId/actions/:name', (req, res) => {
            // A room is created at POST /, not from inside another room.
            if (req.params.name === ROOM_ACTION.CREATE) {
                throw new ActionError(404, ERROR_CODE.UNKNOWN_ACTION, 'Create rooms with POST /api/rooms');
            }
            this.#run(req, res, req.params.name, req.params.roomId, req.body);
        });
    }

    /** Runs an action on the open room whose code is in the body, for a caller who only knows that. */
    #runByCode(req, res, name) {
        const code = validateRoomCode(req.body?.code);
        if (!code.ok) {
            throw fromCheckFailure(code.error);
        }
        const roomId = this.#rooms.findOpenRoomIdByCode(code.value);
        this.#run(req, res, name, roomId, req.body);
    }

    #run(req, res, name, roomId, body) {
        const response = this.#runner.runAction(name, { caller: req.caller, roomId, body });
        res.status(response.status).json(response.body);
    }

    /** The room, when the caller is a member or the server host; otherwise a 404 that reveals nothing. */
    #readableRoom(caller, roomId) {
        const isMember = this.#rooms.seatOf(roomId, caller.playerId) !== null;
        const room = this.#rooms.viewOf(roomId);
        if (!room || (!isMember && !caller.isServerHost)) {
            throw new ActionError(404, ERROR_CODE.ROOM_NOT_FOUND, 'Room not found');
        }
        return room;
    }

    /** The room's latest match as the caller's seat sees it, or a 404. */
    #callersMatch(caller, roomId) {
        const room = this.#readableRoom(caller, roomId);

        let match = null;
        if (room.match) {
            const seat = this.#matches.seatsOf(room.match.id).get(caller.playerId);
            if (seat !== undefined) {
                match = this.#matches.viewFor(room.match.id, seat);
            }
        }
        if (!match) {
            throw new ActionError(404, ERROR_CODE.NO_ACTIVE_MATCH, 'You have no match in this room');
        }
        return match;
    }
}
