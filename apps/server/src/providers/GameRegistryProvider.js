import { GameRegistry } from '../games/GameRegistry.js';
import { REGISTERED_GAMES } from '../games/registeredGames.js';
import { BaseProvider } from './BaseProvider.js';

// The games the server hosts: games/registeredGames.js, or createServer's `games` option in tests.

export class GameRegistryProvider extends BaseProvider {
    register(app) {
        app.register('gameRegistry', () => new GameRegistry(app.options.games ?? REGISTERED_GAMES));
    }
}
