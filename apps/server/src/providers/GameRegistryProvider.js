import { GameRegistry } from '../games/GameRegistry.js';
import { gamesToHost } from '../games/registeredGames.js';
import { BaseProvider } from './BaseProvider.js';

// The games the server hosts: games/registeredGames.js (with the example game only when the
// config's showExampleGames is on), or createServer's `games` option in tests.

export class GameRegistryProvider extends BaseProvider {
    register(app) {
        app.register('gameRegistry', () => {
            const games = app.options.games ?? gamesToHost(app.get('config'));
            return new GameRegistry(games);
        });
    }
}
