import { SYSTEM_CALLER } from '../actions/AccessPolicy.js';
import { createAbandonMatchHandler } from '../actions/roomActions.js';
import { MatchService } from '../services/MatchService.js';
import { BaseProvider } from './BaseProvider.js';

// Matches (MatchService). Booting rebuilds every active match from the database, so a restart
// mid-match carries on where it stopped; a match that no longer replays is abandoned and its room
// sent back to the lobby.

export class MatchesProvider extends BaseProvider {
    register(app) {
        app.register('matchService', () => {
            return new MatchService({
                repositories: app.get('repositories'),
                games: app.get('gameRegistry'),
                snapshotEvery: app.get('config').snapshotEvery,
                logger: app.get('logger'),
                newSeed: app.options.newSeed,
            });
        });
    }

    boot(app) {
        const runner = app.get('roomActionRunner');
        const abandonHandler = createAbandonMatchHandler(app.get('roomService'));
        const abandonRoom = (roomId) => {
            runner.runHandler(abandonHandler, { caller: SYSTEM_CALLER, roomId, body: {} });
        };

        const { rebuilt, abandoned } = app.get('matchService').rebuildActive({ abandonRoom });
        if (rebuilt > 0 || abandoned > 0) {
            app.get('logger').log(`Matches rebuilt: ${rebuilt}, abandoned: ${abandoned}`);
        }
    }
}
