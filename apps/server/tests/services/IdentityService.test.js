import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HOST_COOKIE, IDENTITY_COOKIE } from '@play/protocol';
import { Database } from '../../src/database/Database.js';
import { createRepositories } from '../../src/repositories/index.js';
import { IdentityService } from '../../src/services/IdentityService.js';

const HOST_TOKEN = 'host-token-0123456789';

let database;
let identities;
beforeEach(() => {
    database = Database.openInMemory();
    identities = new IdentityService({
        players: createRepositories(database).players,
        sessionSecret: 'secret',
        hostToken: HOST_TOKEN,
    });
});
afterEach(() => {
    database.close();
});

const cookieFor = (player, token) => {
    return `${IDENTITY_COOKIE}=${encodeURIComponent(identities.identityCookieValue(player.id, token))}`;
};

describe('IdentityService', () => {
    it('identifies a guest from their cookie, and stores only the token\'s hash', () => {
        const { player, token } = identities.register('Sam');
        assert.notEqual(player.tokenHash, token);

        const caller = identities.identify(cookieFor(player, token));
        assert.deepEqual(caller, { playerId: player.id, displayName: 'Sam', isServerHost: false });
    });

    it('refuses no cookie, a bad signature and a wrong token', () => {
        const { player, token } = identities.register('Sam');
        assert.equal(identities.identify(undefined), null);
        assert.equal(identities.identify(`${IDENTITY_COOKIE}=${player.id}.${token}.forged`), null);

        const otherToken = identities.register('Other').token;
        assert.equal(identities.identify(cookieFor(player, otherToken)), null);
    });

    it('marks the server host only with a host cookie for this player and this host token', () => {
        const { player, token } = identities.register('Host');
        const { player: other } = identities.register('Other');
        const hostCookie = `${HOST_COOKIE}=${identities.hostCookieValue(player.id)}`;
        const borrowedCookie = `${HOST_COOKIE}=${identities.hostCookieValue(other.id)}`;

        assert.equal(identities.identify(`${cookieFor(player, token)}; ${hostCookie}`).isServerHost, true);
        assert.equal(identities.identify(`${cookieFor(player, token)}; ${borrowedCookie}`).isServerHost, false);
        assert.equal(identities.isHostToken(HOST_TOKEN), true);
        assert.equal(identities.isHostToken('nope'), false);
    });

    it('renames, refusing bad names', () => {
        const { player } = identities.register('Sam');
        assert.equal(identities.rename(player.id, ' Sammy ').displayName, 'Sammy');
        assert.throws(() => identities.register(''), /display name/);
    });
});
