import { IdentityService } from '../services/IdentityService.js';
import { BaseProvider } from './BaseProvider.js';

// Guest identities and the server host's token (see IdentityService).

export class IdentityProvider extends BaseProvider {
    register(app) {
        app.register('identityService', () => {
            const config = app.get('config');
            return new IdentityService({
                players: app.get('repositories').players,
                sessionSecret: config.sessionSecret,
                hostToken: config.hostToken,
                now: app.get('now'),
            });
        });
    }
}
