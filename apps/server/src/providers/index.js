import { ConfigProvider } from './ConfigProvider.js';
import { DatabaseProvider } from './DatabaseProvider.js';
import { GameRegistryProvider } from './GameRegistryProvider.js';
import { HttpProvider } from './HttpProvider.js';
import { IdentityProvider } from './IdentityProvider.js';
import { MatchesProvider } from './MatchesProvider.js';
import { RealtimeProvider } from './RealtimeProvider.js';
import { RoomsProvider } from './RoomsProvider.js';
import { SchedulerProvider } from './SchedulerProvider.js';

/**
 * The server's providers, in order. Parts are built lazily, so the order doesn't matter for
 * registering; it sets the boot order and, reversed, the shutdown order:
 *   boot     - matches are rebuilt before the realtime endpoint accepts sockets, and the sweep
 *              starts last
 *   shutdown - stop the sweep, close the sockets, close the HTTP server (waiting for in-flight
 *              requests), then close the database
 */
export function createProviders() {
    return [
        new ConfigProvider(),
        new DatabaseProvider(),
        new IdentityProvider(),
        new GameRegistryProvider(),
        new RoomsProvider(),
        new MatchesProvider(),
        new HttpProvider(),
        new RealtimeProvider(),
        new SchedulerProvider(),
    ];
}
