import { App } from './providers/App.js';
import { createProviders } from './providers/index.js';

/**
 * Builds the server through the App container (providers/) without listening. Options (tests):
 *   logger - console-like object (defaults to console)
 *   now    - returns the current Date (defaults to the real clock)
 *   games  - the GameDefinitions to host (defaults to games/registeredGames.js)
 *   epoch  - the realtime epoch (defaults to a random one per boot)
 *   database - an open Database to use instead of DATA_DIR/play.db (Database.openInMemory())
 *   newSeed  - returns the seed for each new match (defaults to a random one)
 * Returns { container, app, server, close }: `app` is the Express app, `server` the http.Server
 * (call listen on it) and close() shuts everything down, the database last.
 */
export function createServer(config, options = {}) {
    const container = new App(config, options);
    for (const provider of createProviders()) {
        container.addProvider(provider);
    }
    container.start();

    return {
        container,
        app: container.get('expressApp'),
        server: container.get('httpServer'),
        close: () => container.close(),
    };
}
