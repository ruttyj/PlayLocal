import http from 'node:http';
import express from 'express';
import { LIMITS } from '@play/protocol';
import { ConfigController } from '../http/controllers/ConfigController.js';
import { GamesController } from '../http/controllers/GamesController.js';
import { HealthController } from '../http/controllers/HealthController.js';
import { HostController } from '../http/controllers/HostController.js';
import { IdentityController } from '../http/controllers/IdentityController.js';
import { PresetsController } from '../http/controllers/PresetsController.js';
import { RoomsController } from '../http/controllers/RoomsController.js';
import { StaticController } from '../http/controllers/StaticController.js';
import { VoiceController } from '../http/controllers/VoiceController.js';
import {
    apiNotFound,
    createErrorHandler,
    createIdentify,
    createRateLimit,
    createRequireHostToken,
    requireCaller,
} from '../http/middleware.js';
import { BaseProvider } from './BaseProvider.js';

// The Express app: the controllers, the middleware in order, and the http.Server the realtime
// endpoint attaches to. Shutting down stops accepting connections and lets in-flight requests
// finish.

const CLOSE_GRACE_MS = 5000;
// Creating guests: plenty for a table of friends sharing one address, little for a script.
const IDENTITY_RATE_LIMIT = { limit: 30, windowMs: 60 * 1000 };

function createExpressApp(app) {
    const expressApp = express();
    expressApp.set('trust proxy', app.get('config').trustProxy);
    expressApp.disable('x-powered-by');

    expressApp.use('/api/health', app.get('healthController').router());
    expressApp.use('/api', express.json({ limit: LIMITS.MAX_HTTP_BODY_BYTES }));
    // The launcher's routes take the host token instead of cookies, so they come before identify.
    expressApp.use('/api/host', createRequireHostToken(app.get('identityService')), app.get('hostController').router());
    expressApp.use('/api', createIdentify(app.get('identityService')));
    expressApp.use('/api/config', app.get('configController').router());
    expressApp.use('/api/games', app.get('gamesController').router());
    expressApp.use('/api/identity', app.get('identityController').router());
    expressApp.use('/api/rooms', requireCaller, app.get('roomsController').router());
    expressApp.use('/api/presets', requireCaller, app.get('presetsController').router());
    expressApp.use('/api/voice', requireCaller, app.get('voiceController').router());
    expressApp.use('/api', apiNotFound);

    expressApp.use(app.get('staticController').router());
    expressApp.use(createErrorHandler(app.get('logger')));
    return expressApp;
}

/** Stops accepting connections, lets in-flight requests finish (up to CLOSE_GRACE_MS), then resolves. */
function closeHttpServer(server) {
    return new Promise((resolve) => {
        if (!server.listening) {
            resolve();
            return;
        }
        server.close(() => resolve());
        server.closeIdleConnections();
        const forceTimer = setTimeout(() => server.closeAllConnections(), CLOSE_GRACE_MS);
        forceTimer.unref();
    });
}

export class HttpProvider extends BaseProvider {
    register(app) {
        this.registerControllers(app);
        app.register('expressApp', () => createExpressApp(app));
        app.register('httpServer', () => http.createServer(app.get('expressApp')));
    }

    registerControllers(app) {
        app.register('healthController', () => new HealthController({ games: app.get('gameRegistry') }));
        app.register('gamesController', () => new GamesController({ games: app.get('gameRegistry') }));
        app.register('configController', () => {
            return new ConfigController({ config: app.get('config'), publicUrl: app.get('publicUrl') });
        });
        app.register('hostController', () => {
            return new HostController({
                rooms: app.get('roomService'),
                games: app.get('gameRegistry'),
                publicUrl: app.get('publicUrl'),
                identities: app.get('identityService'),
            });
        });
        app.register('identityController', () => {
            const now = app.get('now');
            return new IdentityController({
                identities: app.get('identityService'),
                presets: app.get('presetService'),
                rateLimit: createRateLimit({ ...IDENTITY_RATE_LIMIT, now: () => now().getTime() }),
            });
        });
        app.register('roomsController', () => {
            return new RoomsController({
                runner: app.get('roomActionRunner'),
                rooms: app.get('roomService'),
                matches: app.get('matchService'),
            });
        });
        app.register('presetsController', () => new PresetsController({ presets: app.get('presetService') }));
        app.register('voiceController', () => {
            return new VoiceController({ voiceConfig: app.get('config').voice, now: app.get('now') });
        });
        app.register('staticController', () => {
            return new StaticController({ staticDir: app.get('config').staticDir, logger: app.get('logger') });
        });
    }

    shutdown(app) {
        return closeHttpServer(app.get('httpServer'));
    }
}
