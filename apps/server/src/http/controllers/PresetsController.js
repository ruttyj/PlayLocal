import { Controller } from './Controller.js';

// /api/presets (every route needs a caller, and only reaches the caller's own presets). Each
// answers with the presets as they are afterwards: { presets: PresetView[] }.
//   GET    /:gameId             the caller's presets for the game
//   POST   /:gameId             save a new one: { name, options }
//   PATCH  /:gameId/:presetId   change one: { name?, options? }
//   DELETE /:gameId/:presetId   delete one

export class PresetsController extends Controller {
    #presets;

    /** `presets` is the PresetService. */
    constructor({ presets }) {
        super();
        this.#presets = presets;
    }

    routes(router) {
        router.get('/:gameId', (req, res) => {
            this.#sendList(req, res);
        });
        router.post('/:gameId', (req, res) => {
            this.#presets.create(req.caller.playerId, req.params.gameId, req.body);
            this.#sendList(req, res);
        });
        router.patch('/:gameId/:presetId', (req, res) => {
            this.#presets.update(req.caller.playerId, req.params.gameId, req.params.presetId, req.body);
            this.#sendList(req, res);
        });
        router.delete('/:gameId/:presetId', (req, res) => {
            this.#presets.remove(req.caller.playerId, req.params.gameId, req.params.presetId);
            this.#sendList(req, res);
        });
    }

    #sendList(req, res) {
        res.json({ presets: this.#presets.list(req.caller.playerId, req.params.gameId) });
    }
}
