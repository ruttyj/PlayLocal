import { ERROR_CODE, LIMITS, validatePreset } from '@play/protocol';
import { ActionError, fromCheckFailure } from '../domain/errors.js';
import { resolveGameOptions } from '../games/gameOptions.js';
import { newId } from '../lib/random.js';

// The options a player saved for a game, to pick again in a later lobby. Picking one is an
// ordinary setOptions, so it is checked again then: a preset may outlive the rules it was saved
// under.

export class PresetService {
    #presets;
    #games;

    /** `presets` is the PresetRepository, `games` the GameRegistry. */
    constructor({ presets, games }) {
        this.#presets = presets;
        this.#games = games;
    }

    /** The player's presets for the game (protocol PresetView[]), by name. */
    list(playerId, gameId) {
        const presets = this.#presets.listFor(playerId, this.#requireGame(gameId).id);
        return presets.map(({ id, name, options }) => ({ id, name, options }));
    }

    /** Saves options under a name; the player's preset with that name is replaced. body: { name, options } */
    save(playerId, gameId, body) {
        const definition = this.#requireGame(gameId);
        const checked = validatePreset(body);
        if (!checked.ok) {
            throw fromCheckFailure(checked.error);
        }

        const { name, options } = checked.value;
        const resolved = resolveGameOptions(definition, options);
        if (!resolved.ok) {
            throw new ActionError(400, ERROR_CODE.BAD_OPTIONS, resolved.message);
        }

        const saved = this.#presets.listFor(playerId, gameId);
        const sameName = saved.find((preset) => preset.name === name);
        if (sameName) {
            this.#presets.update({ id: sameName.id }, { options });
            return;
        }
        if (saved.length >= LIMITS.MAX_PRESETS_PER_GAME) {
            throw new ActionError(409, ERROR_CODE.TOO_MANY_PRESETS, `You have ${saved.length} presets for ${definition.name}. Delete one to save another.`);
        }
        this.#presets.insert({ id: newId(), playerId, gameId, name, options });
    }

    /** Deletes one of the player's own presets; a 404 for anyone else's. */
    remove(playerId, gameId, presetId) {
        const preset = this.#presets.listFor(playerId, gameId).find((candidate) => candidate.id === presetId);
        if (!preset) {
            throw new ActionError(404, ERROR_CODE.NOT_FOUND, 'You have no such preset');
        }
        this.#presets.delete({ id: preset.id });
    }

    #requireGame(gameId) {
        const definition = this.#games.get(gameId);
        if (!definition) {
            throw new ActionError(404, ERROR_CODE.UNKNOWN_GAME, `There is no game "${gameId}"`);
        }
        return definition;
    }
}
