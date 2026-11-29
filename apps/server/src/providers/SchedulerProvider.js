import { createCloseRoomHandler } from '../actions/roomActions.js';
import { RoomSweeper } from '../scheduler/RoomSweeper.js';
import { BaseProvider } from './BaseProvider.js';

// Timed work: the stale-room sweep, every SWEEP_INTERVAL_MS while the server runs.

const SWEEP_INTERVAL_MS = 10 * 60 * 1000;

export class SchedulerProvider extends BaseProvider {
    #timer = null;

    register(app) {
        app.register('roomSweeper', () => {
            return new RoomSweeper({
                rooms: app.get('repositories').rooms,
                presence: app.get('presenceService'),
                runner: app.get('roomActionRunner'),
                closeHandler: createCloseRoomHandler(app.get('roomService')),
                maxIdleMs: app.get('config').staleRoomMaxIdleMs,
                now: app.get('now'),
                logger: app.get('logger'),
            });
        });
    }

    boot(app) {
        const sweeper = app.get('roomSweeper');
        if (!sweeper.isEnabled) {
            return;
        }
        this.#timer = setInterval(() => sweeper.sweep(), SWEEP_INTERVAL_MS);
        this.#timer.unref();
    }

    shutdown() {
        clearInterval(this.#timer);
        this.#timer = null;
    }
}
