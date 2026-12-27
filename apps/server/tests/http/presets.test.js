import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_CODE, LIMITS } from '@play/protocol';
import { playSkip } from '@play/game-playskip';
import { HttpClient, startTestServer } from '../support/httpHarness.js';
import { makeDataDir, removeDataDir } from '../support/serviceFixture.js';

// Saved game options over HTTP, on a file database so a restart can be tested.

const PATH = '/api/presets/playskip';
const WILD_DECK = { stepCards: true, deck: { ...playSkip.defaultOptions.deck, WILD: 30, TIMES_3: 5 } };

let server;
let dataDir;
before(async () => {
    dataDir = makeDataDir();
    server = await startTestServer({ dataDir });
});
after(async () => {
    await server.close();
    removeDataDir(dataDir);
});

async function newPlayer(displayName) {
    const client = new HttpClient(server.baseUrl);
    await client.identify(displayName);
    return client;
}

describe('/api/presets', () => {
    it('needs a name, and a game the server hosts', async () => {
        assert.equal((await new HttpClient(server.baseUrl).get(PATH)).status, 401);

        const player = await newPlayer('Sam');
        assert.equal((await player.get('/api/presets/chess')).body.code, ERROR_CODE.UNKNOWN_GAME);
        assert.equal((await player.post('/api/presets/chess', { name: 'A', options: {} })).status, 404);
    });

    it('saves, replaces by name, lists by name and deletes', async () => {
        const player = await newPlayer('Sam');
        await player.post(PATH, { name: 'Wild night', options: { stepCards: false } });
        await player.post(PATH, { name: 'Classic', options: { stepCards: false } });
        const saved = await player.post(PATH, { name: ' Wild  night ', options: WILD_DECK });

        assert.equal(saved.status, 200);
        assert.deepEqual(saved.body.presets.map((preset) => preset.name), ['Classic', 'Wild night']);
        assert.deepEqual(saved.body.presets[1].options, WILD_DECK);
        assert.deepEqual((await player.get(PATH)).body, saved.body);

        const deleted = await player.delete(`${PATH}/${saved.body.presets[0].id}`);
        assert.deepEqual(deleted.body.presets.map((preset) => preset.name), ['Wild night']);
    });

    it('keeps each player\'s presets to themselves', async () => {
        const owner = await newPlayer('Owner');
        const other = await newPlayer('Other');
        const { presets } = (await owner.post(PATH, { name: 'Mine', options: WILD_DECK })).body;

        assert.deepEqual((await other.get(PATH)).body, { presets: [] });
        assert.equal((await other.delete(`${PATH}/${presets[0].id}`)).status, 404);
        assert.equal((await owner.get(PATH)).body.presets.length, 1);
    });

    it('refuses options the game would refuse, and saves nothing', async () => {
        const player = await newPlayer('Sam');
        const tooManyWilds = { deck: { ...WILD_DECK.deck, WILD: 1001 } };
        const unknownCard = { deck: { ...WILD_DECK.deck, DIVIDE_0: 1 } };

        assert.equal((await player.post(PATH, { name: 'Bad', options: tooManyWilds })).body.code, ERROR_CODE.BAD_OPTIONS);
        assert.equal((await player.post(PATH, { name: 'Bad', options: unknownCard })).body.code, ERROR_CODE.BAD_OPTIONS);
        assert.equal((await player.post(PATH, { name: 'Bad', options: { teams: true } })).body.code, ERROR_CODE.BAD_OPTIONS);
        assert.equal((await player.post(PATH, { name: '', options: WILD_DECK })).status, 400);
        assert.deepEqual((await player.get(PATH)).body, { presets: [] });
    });

    it('stops at the limit, but still replaces', async () => {
        const player = await newPlayer('Sam');
        for (let index = 1; index <= LIMITS.MAX_PRESETS_PER_GAME; index += 1) {
            assert.equal((await player.post(PATH, { name: `Deck ${index}`, options: WILD_DECK })).status, 200);
        }

        const oneMore = await player.post(PATH, { name: 'One more', options: WILD_DECK });
        assert.equal(oneMore.status, 409);
        assert.equal(oneMore.body.code, ERROR_CODE.TOO_MANY_PRESETS);
        assert.equal((await player.post(PATH, { name: 'Deck 1', options: WILD_DECK })).status, 200);
    });

    it('gives a saved deck back to be played, after a server restart too', async () => {
        const player = await newPlayer('Sam');
        await player.post(PATH, { name: 'Keep', options: WILD_DECK });
        const cookie = player.cookieHeader;
        await server.close();
        server = await startTestServer({ dataDir });

        const response = await fetch(`${server.baseUrl}${PATH}`, { headers: { cookie } });
        const { presets } = await response.json();
        assert.deepEqual(presets.map((preset) => preset.options), [WILD_DECK]);
    });
});
