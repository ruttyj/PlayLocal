import { LIMITS } from '@play/protocol';
import { badRequest } from '../../domain/errors.js';
import { toPublicOrigin } from '../../lib/publicUrl.js';
import { Controller } from './Controller.js';

// /api/host: the launcher's routes. They need the host token as `Authorization: Bearer <token>`
// (HttpProvider puts requireHostToken in front), not cookies, so the launcher never becomes a
// player.
//   GET /rooms        { rooms: HostRoomSummary[] }: every open room with its players
//   PUT /public-url   { publicUrl: string | null }: the tunnel's URL once it is up, null when it
//                     goes down; answers { publicUrl } as stored (the origin only)
//   POST /resume-code { playerId }: a one-time code that signs whoever opens it in as that player,
//                     for one who lost their sign-in; answers { code, lifetimeMs }

/** The launcher's summary of one RoomView (protocol HostRoomSummary). */
function summariseRoom(room, games) {
    const members = [];
    let online = 0;
    for (const member of room.members) {
        members.push({ playerId: member.playerId, displayName: member.displayName, online: member.online });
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
        members,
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
    #identities;

    /**
     * `rooms` is the RoomService, `games` the GameRegistry, `publicUrl` the PublicUrl and
     * `identities` the IdentityService.
     */
    constructor({ rooms, games, publicUrl, identities }) {
        super();
        this.#rooms = rooms;
        this.#games = games;
        this.#publicUrl = publicUrl;
        this.#identities = identities;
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
        router.post('/resume-code', (req, res) => {
            const playerId = req.body?.playerId;
            if (typeof playerId !== 'string') {
                throw badRequest('playerId must be a player\'s id');
            }
            const code = this.#identities.issueHostResumeCode(playerId);
            res.json({ code, lifetimeMs: LIMITS.HOST_RESUME_CODE_LIFETIME_MS });
        });
    }
}
