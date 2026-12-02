// Re-skins everything inside it with a game's accent (A1: the accent is the only colour that
// changes between games). Unknown ids and null get the platform violet.
//
// The accent is also passed down as context, because sheets and other portals render outside
// this element (at the end of <body>) and would otherwise fall back to the platform accent.
import { createContext, useContext, useMemo } from 'react';
import { accentFor, accentVariables } from '../tokens.js';

const GameThemeContext = createContext(null);

/** The accent CSS variables of the nearest GameTheme ({ '--acc', '--acc-rgb' }), or null. */
export function useGameAccent() {
    return useContext(GameThemeContext);
}

export function GameTheme({ gameId, className = '', style, children }) {
    const variables = useMemo(() => accentVariables(accentFor(gameId)), [gameId]);
    return (
        <GameThemeContext.Provider value={variables}>
            <div className={className} style={{ ...variables, ...style }} data-game={gameId ?? 'platform'}>
                {children}
            </div>
        </GameThemeContext.Provider>
    );
}
