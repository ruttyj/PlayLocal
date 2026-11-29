// The games the server hosts, by id. The server knows a game only through its GameDefinition
// (see docs/plans/platform/core-contract.md): it never imports a game's internals.

export class GameRegistry {
    // A Map, so an id like "__proto__" is never found on a prototype.
    #definitions = new Map();

    /** Registers each of `definitions` (from defineGame). */
    constructor(definitions = []) {
        for (const definition of definitions) {
            this.add(definition);
        }
    }

    /** Registers a definition. Throws when its id is taken, so one game can't hide another. */
    add(definition) {
        if (this.#definitions.has(definition.id)) {
            throw new Error(`Game already registered: ${definition.id}`);
        }
        this.#definitions.set(definition.id, definition);
    }

    /** The definition with this id, or null. */
    get(gameId) {
        return this.#definitions.get(gameId) ?? null;
    }

    /** The game players pick when nothing else is chosen: the first registered. */
    defaultGameId() {
        const [first] = this.#definitions.keys();
        return first;
    }

    /** Every game as GET /api/games lists it (protocol GameSummary), in registration order. */
    list() {
        const summaries = [];
        for (const definition of this.#definitions.values()) {
            summaries.push(summarise(definition));
        }
        return summaries;
    }
}

function summarise(definition) {
    return {
        id: definition.id,
        name: definition.name,
        version: definition.version,
        minPlayers: definition.minPlayers,
        maxPlayers: definition.maxPlayers,
        defaultOptions: structuredClone(definition.defaultOptions),
    };
}
