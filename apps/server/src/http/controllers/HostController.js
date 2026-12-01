import { badRequest } from '../../domain/errors.js';
import { toPublicOrigin } from '../../lib/publicUrl.js';
import { Controller } from './Controller.js';

// /api/host: the launcher's routes. They need the host token as `Authorization: Bearer <token>`
// (HttpProvider puts requireHostToken in front), not cookies, so the launcher never becomes a
// player.
//   GET /rooms        { rooms: HostRoomSummary[] }: every open room with its player counts
//   PUT /public-url   { publicUrl: string | null }: the tunnel's URL once it is up, null when it
//                     goes down; answers { publicUrl } as stored (the origin only)

/** The launcher's summary of one RoomView (protocol HostRoomSummary). */
function summariseRoom(room, games) {
    let online = 0;
    for (const member of room.members) {
        if (member.online) {
            online += 1;
        }
    }

    return {
        id: room.id,
        code: room.code,
        gameId: room.gameId,
        gameName: games.get(room.gameId)?.name ?? room.gameId,
        status: room.status,
        players: room.members.length,
        online,
        matchStatus: room.match?.status ?? null,
    };
}

/** The origin to store for a PUT body's publicUrl: null clears it; anything else must be a URL. */
function readPublicUrl(body) {
    const publicUrl = body?.publicUrl;
    if (publicUrl === null) {
        return null;
    }

    const origin = toPublicOrigin(publicUrl);
    if (origin === null) {
        throw badRequest('publicUrl must be an http or https URL, or null');
    }
    return origin;
}

export class HostController extends Controller {
    #rooms;
    #games;
    #publicUrl;

    /** `rooms` is the RoomService, `games` the GameRegistry, `publicUrl` the PublicUrl. */
    constructor({ rooms, games, publicUrl }) {
        super();
        this.#rooms = rooms;
        this.#games = games;
        this.#publicUrl = publicUrl;
    }

    routes(router) {
        router.get('/rooms', (req, res) => {
            const rooms = this.#rooms.listOpen().map((room) => summariseRoom(room, this.#games));
            res.json({ rooms });
        });
        router.put('/public-url', (req, res) => {
            this.#publicUrl.set(readPublicUrl(req.body));
            res.json({ publicUrl: this.#publicUrl.get() });
        });
    }
}
