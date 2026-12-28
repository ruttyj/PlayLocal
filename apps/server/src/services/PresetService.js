import { ERROR_CODE, LIMITS, validatePreset, validatePresetChanges } from '@play/protocol';
import { ActionError, fromCheckFailure } from '../domain/errors.js';
import { resolveGameOptions } from '../games/gameOptions.js';
import { newId } from '../lib/random.js';

// The options a player saved for a game, to pick again in a later lobby. Picking one is an
// ordinary setOptions, so it is checked again then: a preset may outlive the rules it was saved
// under.

// --- Checks -------------------------------------------------------------

/** What a check from the protocol let through; throws what it refused. */
function valueOf(checked) {
    if (!checked.ok) {
        throw fromCheckFailure(checked.error);
    }
    return checked.value;
}

function requireValidOptions(definition, options) {
    const resolved = resolveGameOptions(definition, options);
    if (!resolved.ok) {
        throw new ActionError(400, ERROR_CODE.BAD_OPTIONS, resolved.message);
    }
}

// A name belongs to one preset, so saving can't replace another one by accident.
function requireFreeName(otherPresets, name) {
    const isTaken = otherPresets.some((preset) => preset.name === name);
    if (isTaken) {
        throw new ActionError(409, ERROR_CODE.PRESET_NAME_TAKEN, `You already have one called "${name}". Pick another name.`);
    }
}

// --- Service ------------------------------------------------------------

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

    /** Saves options under a name the player has no preset for yet. body: { name, options } */
    create(playerId, gameId, body) {
        const definition = this.#requireGame(gameId);
        const { name, options } = valueOf(validatePreset(body));
        requireValidOptions(definition, options);

        const saved = this.#presets.listFor(playerId, gameId);
        requireFreeName(saved, name);
        if (saved.length >= LIMITS.MAX_PRESETS_PER_GAME) {
            throw new ActionError(409, ERROR_CODE.TOO_MANY_PRESETS, `You have ${saved.length} presets for ${definition.name}. Delete one to save another.`);
        }
        this.#presets.insert({ id: newId(), playerId, gameId, name, options });
    }

    /**
     * Gives a new guest copies of the presets saved under their name before. The tunnel's address
     * changes with every hosting and the identity cookie stays with the old one, so someone who
     * comes back is a new guest: without this their decks would be gone. The originals stay as
     * they are. Of two presets with one name, the guest who was here last has the one that counts.
     */
    copyFromNamesakes(player) {
        // shortcut: a deck deleted by one guest comes back from an older namesake; fix with real accounts
        for (const { gameId, name, options } of this.#presets.listOfNamesakes(player)) {
            const saved = this.#presets.listFor(player.id, gameId);
            const isTaken = saved.some((preset) => preset.name === name);
            if (!isTaken && saved.length < LIMITS.MAX_PRESETS_PER_GAME) {
                this.#presets.insert({ id: newId(), playerId: player.id, gameId, name, options });
            }
        }
    }

    /**
     * Renames one of the player's own presets, replaces its options, or both; a 404 for anyone
     * else's. body: { name?, options? }
     */
    update(playerId, gameId, presetId, body) {
        const definition = this.#requireGame(gameId);
        const preset = this.#requirePreset(playerId, gameId, presetId);
        const changes = valueOf(validatePresetChanges(body));

        if (changes.options) {
            requireValidOptions(definition, changes.options);
        }
        const others = this.#presets.listFor(playerId, gameId).filter((other) => other.id !== preset.id);
        requireFreeName(others, changes.name);
        this.#presets.update({ id: preset.id }, changes);
    }

    /** Deletes one of the player's own presets; a 404 for anyone else's. */
    remove(playerId, gameId, presetId) {
        const preset = this.#requirePreset(playerId, gameId, presetId);
        this.#presets.delete({ id: preset.id });
    }

    #requirePreset(playerId, gameId, presetId) {
        const preset = this.#presets.listFor(playerId, gameId).find((candidate) => candidate.id === presetId);
        if (!preset) {
            throw new ActionError(404, ERROR_CODE.NOT_FOUND, 'You have no such preset');
        }
        return preset;
    }

    #requireGame(gameId) {
        const definition = this.#games.get(gameId);
        if (!definition) {
            throw new ActionError(404, ERROR_CODE.UNKNOWN_GAME, `There is no game "${gameId}"`);
        }
        return definition;
    }
}
