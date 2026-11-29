import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../src/providers/App.js';
import { BaseProvider } from '../../src/providers/BaseProvider.js';
import { createProviders } from '../../src/providers/index.js';

describe('App container', () => {
    it('builds a part lazily, once', () => {
        const app = new App({});
        let builds = 0;
        app.register('part', () => {
            builds += 1;
            return { builds };
        });

        assert.equal(builds, 0);
        assert.equal(app.get('part'), app.get('part'));
        assert.equal(builds, 1);
    });

    it('refuses a second registration, an unknown name and a dependency cycle', () => {
        const app = new App({});
        app.register('a', () => app.get('b'));
        app.register('b', () => app.get('a'));

        assert.throws(() => app.register('a', () => 1), /Already registered/);
        assert.throws(() => app.get('missing'), /Nothing registered/);
        assert.throws(() => app.get('a'), /Dependency cycle/);
    });

    it('registers every provider before booting any, and shuts down in reverse, awaiting each', async () => {
        const calls = [];
        class Recorder extends BaseProvider {
            constructor(name) {
                super();
                this.name = name;
            }

            register() {
                calls.push(`register ${this.name}`);
            }

            boot() {
                calls.push(`boot ${this.name}`);
            }

            shutdown() {
                calls.push(`shutdown ${this.name}`);
                return Promise.resolve();
            }
        }

        const app = new App({});
        app.addProvider(new Recorder('first'));
        app.addProvider(new Recorder('second'));
        app.start();
        await app.close();

        assert.deepEqual(calls, [
            'register first', 'register second',
            'boot first', 'boot second',
            'shutdown second', 'shutdown first',
        ]);
    });

    it('lists the providers in the plan\'s order', () => {
        const names = createProviders().map((provider) => provider.constructor.name);
        assert.deepEqual(names, [
            'ConfigProvider', 'DatabaseProvider', 'IdentityProvider', 'GameRegistryProvider',
            'RoomsProvider', 'MatchesProvider', 'HttpProvider', 'RealtimeProvider', 'SchedulerProvider',
        ]);
    });
});
