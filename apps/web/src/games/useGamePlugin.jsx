// Lazy access to a game's drawn parts. Each part is a React.lazy component made once per game,
// so the module loads the first time any part renders (inside a Suspense) and is cached after.
import { lazy } from 'react';
import { gamePluginFor } from './registry.js';

// gameId -> { Table, RulesSheet, Thumbnail, OptionsEditor }
const lazyParts = new Map();

function lazyPart(plugin, name) {
    return lazy(async () => {
        const module = await plugin.load();
        return { default: module[name] };
    });
}

/**
 * The plugin's metadata plus lazy { Table, RulesSheet, Thumbnail, OptionsEditor }, or null for an
 * unknown game. OptionsEditor is null for a game without one.
 */
export function useGamePlugin(gameId) {
    const plugin = gamePluginFor(gameId);
    if (!plugin) {
        return null;
    }

    if (!lazyParts.has(gameId)) {
        lazyParts.set(gameId, {
            Table: lazyPart(plugin, 'Table'),
            RulesSheet: lazyPart(plugin, 'RulesSheet'),
            Thumbnail: lazyPart(plugin, 'Thumbnail'),
            OptionsEditor: plugin.hasOptionsEditor ? lazyPart(plugin, 'OptionsEditor') : null,
        });
    }
    return { ...plugin, ...lazyParts.get(gameId) };
}
