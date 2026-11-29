import { Controller } from './Controller.js';

/**
 * GET /api/health: whether the server is up. The desktop launcher waits for it before opening the
 * tunnel, so it needs no identity.
 */
export class HealthController extends Controller {
    #games;

    /** `games` is the GameRegistry. */
    constructor({ games }) {
        super();
        this.#games = games;
    }

    routes(router) {
        router.get('/', (req, res) => {
            res.json({ ok: true, games: this.#games.list().length });
        });
    }
}
