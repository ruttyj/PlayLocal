import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { clientAddress } from '../../src/lib/clientAddress.js';

// Express's own compiled trust function, as the server passes it.
const trustFunction = (setting) => {
    const app = express();
    app.set('trust proxy', setting);
    return app.get('trust proxy fn');
};

const request = (remoteAddress, forwardedFor) => {
    const headers = {};
    if (forwardedFor !== undefined) {
        headers['x-forwarded-for'] = forwardedFor;
    }
    return { socket: { remoteAddress }, headers };
};

describe('clientAddress', () => {
    const loopbackOnly = trustFunction('loopback');

    it('takes the address cloudflared forwards from loopback', () => {
        assert.equal(clientAddress(request('127.0.0.1', '203.0.113.7'), loopbackOnly), '203.0.113.7');
        assert.equal(clientAddress(request('::1', '203.0.113.7'), loopbackOnly), '203.0.113.7');
    });

    it('reads only the hop the trusted proxy added, not what the client claimed before it', () => {
        assert.equal(clientAddress(request('127.0.0.1', '10.9.9.9, 203.0.113.7'), loopbackOnly), '203.0.113.7');
    });

    it('ignores X-Forwarded-For from an address it does not trust, such as the LAN', () => {
        assert.equal(clientAddress(request('192.168.1.20', '203.0.113.7'), loopbackOnly), '192.168.1.20');
    });

    it('is the peer when nothing was forwarded', () => {
        assert.equal(clientAddress(request('127.0.0.1'), loopbackOnly), '127.0.0.1');
    });
});
