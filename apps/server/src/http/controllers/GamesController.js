import { Controller } from './Controller.js';

/** GET /api/games: the games this server hosts (protocol GameSummary[]). */
export class GamesController extends Controller {
    #games;

    /** `games` is the GameRegistry. */
    constructor({ games }) {
        super();
        this.#games = games;
    }

    routes(router) {
        router.get('/', (req, res) => {
            res.json({ games: this.#games.list() });
        });
    }
}
