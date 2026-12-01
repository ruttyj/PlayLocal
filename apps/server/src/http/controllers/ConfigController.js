import { Controller } from './Controller.js';

/**
 * GET /api/config: what the web client needs before anything else (protocol ServerConfigView).
 * Needs no identity. publicUrl is read per request, since the launcher sets it after boot.
 */
export class ConfigController extends Controller {
    #config;
    #publicUrl;

    /** `config` is loadConfig()'s result, `publicUrl` the PublicUrl. */
    constructor({ config, publicUrl }) {
        super();
        this.#config = config;
        this.#publicUrl = publicUrl;
    }

    routes(router) {
        router.get('/', (req, res) => {
            res.json({
                publicUrl: this.#publicUrl.get(),
                allowGuestRooms: this.#config.allowGuestRooms,
            });
        });
    }
}
