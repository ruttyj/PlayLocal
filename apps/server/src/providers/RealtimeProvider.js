import crypto from 'node:crypto';
import { RealtimeServer } from '../realtime/RealtimeServer.js';
import { RoomChannels } from '../realtime/RoomChannels.js';
import { SocketHandlerRegistry } from '../realtime/SocketHandlerRegistry.js';
import {
    ActionHandler,
    CommandHandler,
    PingHandler,
    SubscribeHandler,
    UnsubscribeHandler,
} from '../realtime/handlers/index.js';
import { VoiceJoinHandler, VoiceLeaveHandler, VoiceSignalHandler } from '../realtime/handlers/voice.js';
import { BaseProvider } from './BaseProvider.js';

// The WebSocket endpoint on /api/realtime, the room channels it publishes through, and the
// handlers for each client message type.

export class RealtimeProvider extends BaseProvider {
    register(app) {
        app.register('roomChannels', () => {
            return new RoomChannels({
                rooms: app.get('roomService'),
                matches: app.get('matchService'),
                presence: app.get('presenceService'),
                voice: app.get('voiceService'),
                // A new epoch per boot tells reconnecting clients their seq is from before.
                epoch: app.options.epoch ?? crypto.randomBytes(8).toString('hex'),
            });
        });
        app.register('socketHandlers', () => {
            const channels = app.get('roomChannels');
            const runner = app.get('roomActionRunner');
            const rooms = app.get('roomService');
            const voice = app.get('voiceService');
            return new SocketHandlerRegistry([
                new PingHandler(),
                new SubscribeHandler({ channels }),
                new UnsubscribeHandler({ channels }),
                new ActionHandler({ runner }),
                new CommandHandler({ runner }),
                new VoiceJoinHandler({ rooms, voice, channels }),
                new VoiceLeaveHandler({ voice, channels }),
                new VoiceSignalHandler({ voice }),
            ]);
        });
        app.register('realtimeServer', () => {
            return new RealtimeServer({
                identities: app.get('identityService'),
                channels: app.get('roomChannels'),
                handlers: app.get('socketHandlers'),
                logger: app.get('logger'),
                publicUrl: app.get('publicUrl'),
                rateLimit: app.get('config').realtimeRateLimit,
                connectionLimits: app.get('config').realtimeConnectionLimits,
                // The same rule Express uses for req.ip, so a socket behind the tunnel counts by
                // the player's address rather than cloudflared's.
                isTrustedProxy: app.get('expressApp').get('trust proxy fn'),
            });
        });
    }

    boot(app) {
        app.get('realtimeServer').attach(app.get('httpServer'));
    }

    shutdown(app) {
        app.get('realtimeServer').close();
    }
}
