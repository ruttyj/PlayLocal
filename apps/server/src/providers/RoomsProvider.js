import { AccessPolicy } from '../actions/AccessPolicy.js';
import { RoomActionRunner } from '../actions/RoomActionRunner.js';
import { createRoomActions } from '../actions/roomActions.js';
import { PresenceService } from '../services/PresenceService.js';
import { PresetService } from '../services/PresetService.js';
import { RoomService } from '../services/RoomService.js';
import { VoiceService } from '../services/VoiceService.js';
import { BaseProvider } from './BaseProvider.js';

// Rooms: the rules (RoomService), who is online (PresenceService), who is in voice chat
// (VoiceService), the options players saved to pick in a lobby (PresetService), the room actions and
// the runner every action goes through.

export class RoomsProvider extends BaseProvider {
    register(app) {
        app.register('presenceService', () => new PresenceService({ now: app.get('now') }));
        app.register('voiceService', () => new VoiceService());
        app.register('roomService', () => {
            return new RoomService({
                repositories: app.get('repositories'),
                games: app.get('gameRegistry'),
                matches: app.get('matchService'),
                presence: app.get('presenceService'),
                voice: app.get('voiceService'),
                allowGuestRooms: app.get('config').allowGuestRooms,
                roomCodeLength: app.get('config').roomCodeLength,
            });
        });
        app.register('presetService', () => {
            return new PresetService({ presets: app.get('repositories').presets, games: app.get('gameRegistry') });
        });
        app.register('roomActions', () => createRoomActions(app.get('roomService')));
        app.register('roomActionRunner', () => {
            const roomService = app.get('roomService');
            return new RoomActionRunner({
                database: app.get('database'),
                repositories: app.get('repositories'),
                actions: app.get('roomActions'),
                accessPolicy: new AccessPolicy(),
                viewRoom: (roomId) => roomService.viewOf(roomId),
                // Looked up at publish time: the channels are the Realtime provider's, and they
                // need the room service this runner sits beside.
                getPublisher: () => app.get('roomChannels'),
                logger: app.get('logger'),
                now: app.get('now'),
            });
        });
    }
}
