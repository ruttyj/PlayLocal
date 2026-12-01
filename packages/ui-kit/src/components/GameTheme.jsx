// Re-skins everything inside it with a game's accent (A1: the accent is the only colour that
// changes between games). Unknown ids and null get the platform violet.
import { accentFor, accentVariables } from '../tokens.js';

export function GameTheme({ gameId, className = '', style, children }) {
    const variables = accentVariables(accentFor(gameId));
    return (
        <div className={className} style={{ ...variables, ...style }} data-game={gameId ?? 'platform'}>
            {children}
        </div>
    );
}
