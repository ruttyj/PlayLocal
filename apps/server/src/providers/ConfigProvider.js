import { PublicUrl } from '../lib/publicUrl.js';
import { BaseProvider } from './BaseProvider.js';

// The settings and the cross-cutting parts every other area reads:
//   config    - loadConfig()'s result
//   logger    - console-like (createServer's `logger` option, else console)
//   now       - returns the current Date (createServer's `now` option, for tests)
//   publicUrl - the URL players reach the server on (PublicUrl), starting at config.publicUrl;
//               the launcher changes it while the server runs

export class ConfigProvider extends BaseProvider {
    register(app) {
        app.register('config', () => app.config);
        app.register('logger', () => app.options.logger ?? console);
        app.register('now', () => app.options.now ?? (() => new Date()));
        app.register('publicUrl', () => new PublicUrl(app.get('config').publicUrl));
    }
}
