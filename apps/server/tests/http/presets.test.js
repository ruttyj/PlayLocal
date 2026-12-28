import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_CODE, LIMITS } from '@play/protocol';
import { playSkip } from '@play/game-playskip';
import { HttpClient, startTestServer } from '../support/httpHarness.js';
import { makeDataDir, removeDataDir } from '../support/serviceFixture.js';

// Saved game options over HTTP, on a file database so a restart can be tested.

const PATH = '/api/presets/playskip';
const CUSTOM_DECK = { stepCards: true, deck: { ...playSkip.defaultOptions.deck, PLUS_1: 30, TIMES_3: 5 } };
// One of each card: too few to deal two players.
const TINY_DECK = { deck: Object.fromEntries(Object.keys(playSkip.defaultOptions.deck).map((key) => [key, 1])) };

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

let playerCount = 0;

/** Every player has a name of their own unless one is given: a namesake starts with copies of the presets. */
async function newPlayer(displayName = `Sam ${(playerCount += 1)}`) {
    const client = new HttpClient(server.baseUrl);
    await client.identify(displayName);
    return client;
}

/** Saves a preset for the player and returns it as the server lists it. */
async function savePreset(player, name, options = CUSTOM_DECK) {
    const { body } = await player.post(PATH, { name, options });
    return body.presets.find((preset) => preset.name === name);
}

const listPresets = async (player) => (await player.get(PATH)).body.presets;

describe('/api/presets', () => {
    it('needs a name, and a game the server hosts', async () => {
        assert.equal((await new HttpClient(server.baseUrl).get(PATH)).status, 401);

        const player = await newPlayer();
        assert.equal((await player.get('/api/presets/chess')).body.code, ERROR_CODE.UNKNOWN_GAME);
        assert.equal((await player.post('/api/presets/chess', { name: 'A', options: {} })).status, 404);
    });

    it('saves, lists by name and deletes', async () => {
        const player = await newPlayer();
        await player.post(PATH, { name: ' Wild  night ', options: CUSTOM_DECK });
        const saved = await player.post(PATH, { name: 'Classic', options: { stepCards: false } });

        assert.equal(saved.status, 200);
        assert.deepEqual(saved.body.presets.map((preset) => preset.name), ['Classic', 'Wild night']);
        assert.deepEqual(saved.body.presets[1].options, CUSTOM_DECK);
        assert.deepEqual((await player.get(PATH)).body, saved.body);

        const deleted = await player.delete(`${PATH}/${saved.body.presets[0].id}`);
        assert.deepEqual(deleted.body.presets.map((preset) => preset.name), ['Wild night']);
    });

    it('keeps each player\'s presets to themselves', async () => {
        const owner = await newPlayer('Owner');
        const other = await newPlayer('Other');
        const { presets } = (await owner.post(PATH, { name: 'Mine', options: CUSTOM_DECK })).body;

        assert.deepEqual((await other.get(PATH)).body, { presets: [] });
        assert.equal((await other.delete(`${PATH}/${presets[0].id}`)).status, 404);
        const stolen = await other.patch(`${PATH}/${presets[0].id}`, { name: 'Stolen', options: { stepCards: false } });
        assert.equal(stolen.status, 404);
        assert.equal(stolen.body.code, ERROR_CODE.NOT_FOUND);
        assert.deepEqual(await listPresets(owner), presets);
    });

    it('gives a guest who comes back without their cookie copies of their presets', async () => {
        const before = await newPlayer('Jordan');
        const kept = await savePreset(before, 'Wild night');
        const other = await newPlayer('Janice');

        const after = await newPlayer('jordan');
        const [copy] = await listPresets(after);
        assert.deepEqual([copy.name, copy.options], ['Wild night', CUSTOM_DECK]);
        assert.deepEqual(await listPresets(other), []);

        // A copy is the new guest's own: nothing they do to it reaches the original.
        await after.delete(`${PATH}/${copy.id}`);
        assert.deepEqual(await listPresets(before), [kept]);
    });

    it('lets two players use the same name', async () => {
        const first = await newPlayer('First');
        const second = await newPlayer('Second');

        assert.ok(await savePreset(first, 'Wild night'));
        assert.ok(await savePreset(second, 'Wild night'));
    });

    it('changes the name and the options of a preset, which keeps its id', async () => {
        const player = await newPlayer();
        const { id } = await savePreset(player, 'Wild night');
        const options = { stepCards: false, deck: CUSTOM_DECK.deck };

        const changed = await player.patch(`${PATH}/${id}`, { name: ' Calm  night ', options });

        assert.equal(changed.status, 200);
        assert.deepEqual(changed.body, { presets: [{ id, name: 'Calm night', options }] });
        assert.deepEqual((await player.get(PATH)).body, changed.body);
    });

    it('changes only what the request names', async () => {
        const player = await newPlayer();
        const { id } = await savePreset(player, 'Wild night');

        await player.patch(`${PATH}/${id}`, { name: 'Renamed' });
        assert.deepEqual(await listPresets(player), [{ id, name: 'Renamed', options: CUSTOM_DECK }]);

        await player.patch(`${PATH}/${id}`, { options: { stepCards: false } });
        assert.deepEqual(await listPresets(player), [{ id, name: 'Renamed', options: { stepCards: false } }]);
    });

    it('has no preset to change under an unknown id, or for another game', async () => {
        const player = await newPlayer();
        const { id } = await savePreset(player, 'Wild night');

        assert.equal((await player.patch(`${PATH}/nope`, { name: 'New' })).status, 404);
        assert.equal((await player.patch(`/api/presets/playflip/${id}`, { name: 'New' })).status, 404);
        assert.equal((await player.patch(`/api/presets/chess/${id}`, { name: 'New' })).body.code, ERROR_CODE.UNKNOWN_GAME);
        assert.equal((await new HttpClient(server.baseUrl).patch(`${PATH}/${id}`, { name: 'New' })).status, 401);
        assert.deepEqual(await listPresets(player), [{ id, name: 'Wild night', options: CUSTOM_DECK }]);
    });

    it('refuses a name the player already uses, and overwrites nothing', async () => {
        const player = await newPlayer();
        const calm = await savePreset(player, 'Calm night', { stepCards: false });
        const wild = await savePreset(player, 'Wild night');

        const created = await player.post(PATH, { name: ' Calm  night ', options: CUSTOM_DECK });
        const renamed = await player.patch(`${PATH}/${wild.id}`, { name: 'Calm night', options: { stepCards: false } });

        for (const refused of [created, renamed]) {
            assert.equal(refused.status, 409);
            assert.equal(refused.body.code, ERROR_CODE.PRESET_NAME_TAKEN);
            assert.match(refused.body.message, /already have one called "Calm night"/);
        }
        assert.deepEqual(await listPresets(player), [calm, wild]);
    });

    it('lets a preset keep its own name when its options change', async () => {
        const player = await newPlayer();
        const { id } = await savePreset(player, 'Wild night');

        const changed = await player.patch(`${PATH}/${id}`, { name: 'Wild night', options: { stepCards: false } });

        assert.deepEqual(changed.body.presets, [{ id, name: 'Wild night', options: { stepCards: false } }]);
    });

    it('refuses options the game would refuse, and saves nothing', async () => {
        const player = await newPlayer();
        const tooManyPlusOnes = { deck: { ...CUSTOM_DECK.deck, PLUS_1: 1001 } };
        const unknownCard = { deck: { ...CUSTOM_DECK.deck, DIVIDE_0: 1 } };

        assert.equal((await player.post(PATH, { name: 'Bad', options: tooManyPlusOnes })).body.code, ERROR_CODE.BAD_OPTIONS);
        assert.equal((await player.post(PATH, { name: 'Bad', options: unknownCard })).body.code, ERROR_CODE.BAD_OPTIONS);
        assert.equal((await player.post(PATH, { name: 'Bad', options: { teams: true } })).body.code, ERROR_CODE.BAD_OPTIONS);
        assert.equal((await player.post(PATH, { name: '', options: CUSTOM_DECK })).status, 400);
        assert.deepEqual((await player.get(PATH)).body, { presets: [] });
    });

    it('refuses a change the game or the name rules would refuse, and changes nothing', async () => {
        const player = await newPlayer();
        const preset = await savePreset(player, 'Wild night');
        const path = `${PATH}/${preset.id}`;

        const tiny = await player.patch(path, { name: 'Tiny', options: TINY_DECK });
        assert.equal(tiny.status, 400);
        assert.equal(tiny.body.code, ERROR_CODE.BAD_OPTIONS);
        assert.equal((await player.patch(path, { options: { teams: true } })).body.code, ERROR_CODE.BAD_OPTIONS);
        assert.equal((await player.patch(path, { options: null })).status, 400);
        assert.equal((await player.patch(path, { name: ' ' })).status, 400);
        assert.equal((await player.patch(path, { name: 'x'.repeat(LIMITS.PRESET_NAME_MAX + 1) })).status, 400);
        assert.deepEqual(await listPresets(player), [preset]);
    });

    it('stops at the limit, but still changes the ones there are', async () => {
        const player = await newPlayer();
        for (let index = 1; index <= LIMITS.MAX_PRESETS_PER_GAME; index += 1) {
            assert.equal((await player.post(PATH, { name: `Deck ${index}`, options: CUSTOM_DECK })).status, 200);
        }

        const oneMore = await player.post(PATH, { name: 'One more', options: CUSTOM_DECK });
        assert.equal(oneMore.status, 409);
        assert.equal(oneMore.body.code, ERROR_CODE.TOO_MANY_PRESETS);

        const [preset] = await listPresets(player);
        assert.equal((await player.patch(`${PATH}/${preset.id}`, { name: 'Renamed' })).status, 200);
        await player.delete(`${PATH}/${preset.id}`);
        assert.equal((await player.post(PATH, { name: 'One more', options: CUSTOM_DECK })).status, 200);
    });

    it('gives a saved deck back to be played, after a server restart too', async () => {
        const player = await newPlayer();
        await player.post(PATH, { name: 'Keep', options: CUSTOM_DECK });
        const cookie = player.cookieHeader;
        await server.close();
        server = await startTestServer({ dataDir });

        const response = await fetch(`${server.baseUrl}${PATH}`, { headers: { cookie } });
        const { presets } = await response.json();
        assert.deepEqual(presets.map((preset) => preset.options), [CUSTOM_DECK]);
    });
});
