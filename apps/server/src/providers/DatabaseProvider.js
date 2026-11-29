import { Database } from '../database/Database.js';
import { createRepositories } from '../repositories/index.js';
import { BaseProvider } from './BaseProvider.js';

// The SQLite database (opened and migrated on first use) and one repository per table. Shut down
// last, after the HTTP server has finished its requests.

export class DatabaseProvider extends BaseProvider {
    register(app) {
        app.register('database', () => Database.open(app.get('config').dataDir));
        app.register('repositories', () => createRepositories(app.get('database')));
    }

    shutdown(app) {
        app.get('database').close();
    }
}
