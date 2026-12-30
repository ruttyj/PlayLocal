// The host's decks in the game sheet: the gallery, the editor and the name sheet, against the
// server's preset routes and a room, both in memory.
import { useState } from 'react';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster, toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ERROR_CODE, LIMITS, validatePreset, validatePresetChanges } from '@play/protocol';
import { playSkip } from '@play/game-playskip';
import { MAX_AMOUNT } from '@play/game-playskip/special-cards';
import { updateFeedbackSettings } from '@play/ui-kit';
import { gamePluginFor } from '@/games/registry.js';
import { GameSheet } from '@/lobby/GameSheet.jsx';

const DEFAULTS = playSkip.defaultOptions;
const optionsWith = (counts, stepCards = true) => ({ stepCards, deck: { ...DEFAULTS.deck, ...counts } });
/** The options a deck is saved with: no special cards it has no copies of. */
const { PLUS_2, MINUS_1, ...ORDINARY } = DEFAULTS.deck;
/** The default deck as it was saved when it had wilds instead of +1s. */
const { PLUS_1, ...withoutPlusOnes } = DEFAULTS.deck;
const OLD_DECK = { ...withoutPlusOnes, WILD: PLUS_1 };

// The sheets are big for jsdom: on a busy computer they need time, and whether each element is
// hidden is left to the end-to-end tests.
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 5000, defaultHidden: true });

// --- The server and the room ---------------------------------------------------------

let presets;
let requests;
// Answers the next change instead of the server: a function that returns a Response or throws.
let answerNextChange;
let isListBroken;

const answer = (status, body) => new Response(JSON.stringify(body), { status });
const refusal = (status, code, message) => () => answer(status, { code, message });

/** The preset routes as the server has them, without its check of the options. */
async function presetRoutes(path, { method, body }) {
    const [, , , , id] = path.split('/');
    const sent = body && JSON.parse(body);
    requests.push({ method, id, body: sent });
    if (method === 'GET') {
        return isListBroken ? answer(500, { message: 'Broken' }) : answer(200, { presets });
    }

    if (answerNextChange) {
        const answerThis = answerNextChange;
        answerNextChange = null;
        return answerThis();
    }
    const { value } = method === 'POST' ? validatePreset(sent) : validatePresetChanges(sent ?? {});
    if (presets.some((preset) => preset.name === value.name && preset.id !== id)) {
        return answer(409, { code: ERROR_CODE.PRESET_NAME_TAKEN, message: `You already have one called "${value.name}".` });
    }
    if (method === 'POST') {
        presets = [...presets, { id: `new-${requests.length}`, ...value }];
        return answer(201, { presets });
    }
    if (!presets.some((preset) => preset.id === id)) {
        return answer(404, { code: ERROR_CODE.NOT_FOUND, message: 'You have no such preset' });
    }
    if (method === 'PATCH') {
        presets = presets.map((preset) => (preset.id === id ? { ...preset, ...value } : preset));
    } else {
        presets = presets.filter((preset) => preset.id !== id);
    }
    return answer(200, { presets });
}

/** The game sheet with a room behind it that takes each change a moment later, as the server does. */
function SheetWithRoom({ startOptions, onChangeOptions }) {
    const [options, setOptions] = useState(startOptions);
    const game = {
        id: 'playskip', name: 'PlaySkip', minPlayers: 2, maxPlayers: 6, defaultOptions: DEFAULTS, plugin: gamePluginFor('playskip'),
    };

    async function change(changes) {
        onChangeOptions(changes);
        await new Promise((resolve) => setTimeout(resolve, 5));
        setOptions((current) => ({ ...current, ...changes }));
    }

    return (
        <GameSheet
            open
            onOpenChange={() => {}}
            games={[game]}
            room={{ gameId: 'playskip', options }}
            onChooseGame={() => {}}
            onChangeOptions={change}
            onChangeVoice={() => {}}
            isBusy={false}
            isVoiceOn={false}
        />
    );
}

beforeEach(() => {
    presets = [
        { id: 'night', name: 'Triple night', options: optionsWith({ TIMES_3: 4 }) },
        { id: 'west', name: 'Wild west', options: optionsWith({ PLUS_1: 60 }, false) },
    ];
    requests = [];
    answerNextChange = null;
    isListBroken = false;
    vi.stubGlobal('fetch', presetRoutes);
    // jsdom lays nothing out, so there is nothing to scroll.
    Element.prototype.scrollIntoView = vi.fn();
    localStorage.clear();
    updateFeedbackSettings({ motion: 'reduced' });
    return () => {
        toast.dismiss();
        vi.unstubAllGlobals();
    };
});

/** Shows the sheet for a room with these options; resolves, once the decks are there, to the room's mock. */
async function renderSheet(options = {}) {
    // Whatever goes to the room, the game must take.
    const onChangeOptions = vi.fn((changes) => {
        expect(playSkip.validateOptions({ ...DEFAULTS, ...changes })).toBeNull();
    });
    render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <SheetWithRoom startOptions={options} onChangeOptions={onChangeOptions} />
            <Toaster />
        </QueryClientProvider>,
    );
    // The first sheet also loads the game's code, which takes a while on a busy computer.
    await screen.findByRole('region', { name: 'Decks' }, { timeout: 20_000 });
    await waitFor(() => expect(screen.queryByText('Loading your decks')).toBeNull());
    return onChangeOptions;
}

// --- What a player does and sees ----------------------------------------------------------

const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label, text) => fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
const tile = (name) => screen.getByRole('listitem', { name });
const tileNames = (list) => within(screen.getByRole('list', { name: list })).getAllByRole('listitem').map((item) => item.getAttribute('aria-label'));
/** The picture of what is in a deck; the fan of cards beside it is decoration. */
const chart = (name) => within(tile(name)).getByRole('img', { hidden: false });
const deckInUse = () => screen.getAllByRole('listitem').find((item) => item.getAttribute('aria-current') === 'true')?.getAttribute('aria-label');
const changes = () => requests.filter((request) => request.method !== 'GET');
/** Waits until the sheet with this title is the one on top: opened, or uncovered again. */
const sheetOnTop = (title) => waitFor(() => expect(screen.getAllByRole('dialog').at(-1)).toHaveAccessibleName(title));
const gallery = () => sheetOnTop('Choose a game');

describe('the deck gallery', () => {
    it('shows the built-in decks first, then the player\'s, and which one the room plays', async () => {
        await renderSheet();
        expect(tileNames('Built-in decks')).toEqual(['Standard', 'Plus and minus']);
        expect(tileNames('Your decks')).toEqual(['Triple night', 'Wild west']);
        expect(deckInUse()).toBe('Standard');
        expect(tile('Triple night')).toHaveTextContent('184 cards');
        expect(chart('Triple night')).toHaveAccessibleName('12 of each number, 18 of +1, 12 of +2, 6 of −1, 4 of ×3');
        // The special cards the deck lists are turned off, so they are not in it.
        expect(tile('Wild west')).toHaveTextContent('204 cards');
        expect(chart('Wild west')).toHaveAccessibleName('12 of each number, 60 of +1');
    });

    it('offers no more than using and duplicating a built-in deck', async () => {
        await renderSheet();
        const buttonsOf = (name) => within(tile(name)).getAllByRole('button').map((button) => button.getAttribute('aria-label'));
        expect(buttonsOf('Plus and minus')).toEqual(['Use Plus and minus', 'Duplicate Plus and minus']);
        expect(buttonsOf('Wild west')).toEqual(['Use Wild west', 'Edit Wild west', 'Rename Wild west', 'Duplicate Wild west', 'Delete Wild west']);
    });

    it('uses a deck in the room, and tells the room nothing about the one it already plays', async () => {
        const onChangeOptions = await renderSheet();
        click('Use Triple night');
        await waitFor(() => expect(deckInUse()).toBe('Triple night'));
        expect(onChangeOptions.mock.calls).toEqual([[presets[0].options]]);

        click('In use Triple night');
        click('Use Standard');
        await waitFor(() => expect(deckInUse()).toBe('Standard'));
        expect(onChangeOptions.mock.calls.slice(1)).toEqual([[{ stepCards: false, deck: DEFAULTS.deck }]]);
        expect(changes()).toEqual([]);
    });

    it('recognises a deck by its cards, however an old one is stored', async () => {
        presets = [{ id: 'old', name: 'Old', options: optionsWith({ NUMBER_1: 20, TIMES_3: 9 }, false) }];
        await renderSheet({ stepCards: true, deck: { ...ORDINARY, NUMBER_1: 20 } });
        expect(deckInUse()).toBe('Old');
    });

    it('works for a room and a preset from before there were decks', async () => {
        presets = [{ id: 'first', name: 'First', options: { stepCards: true } }];
        await renderSheet({ stockSize: null });
        expect(deckInUse()).toBe('Standard');
        expect(tile('First')).toHaveTextContent('180 cards');
    });

    it('shows a room and a deck saved with wilds as the same decks with +1s', async () => {
        presets = [{ id: 'old', name: 'Old', options: { stepCards: true, deck: { ...OLD_DECK, WILD: 30 } } }];
        const onChangeOptions = await renderSheet({ ...DEFAULTS, deck: OLD_DECK });
        expect(deckInUse()).toBe('Standard');
        expect(screen.queryByText('Unsaved deck')).toBeNull();
        expect(tile('Old')).toHaveTextContent('192 cards');
        expect(chart('Old')).toHaveAccessibleName('12 of each number, 30 of +1, 12 of +2, 6 of −1');

        click('Use Old');
        await waitFor(() => expect(deckInUse()).toBe('Old'));
        expect(onChangeOptions.mock.calls).toEqual([[optionsWith({ PLUS_1: 30 })]]);
    });

    it('marks the deck picked last when a copy has the same cards', async () => {
        const onChangeOptions = await renderSheet();
        click('Use Triple night');
        await waitFor(() => expect(deckInUse()).toBe('Triple night'));
        click('Duplicate Triple night');
        await screen.findByRole('listitem', { name: 'Triple night copy' });
        expect(deckInUse()).toBe('Triple night');

        click('Use Triple night copy');
        await waitFor(() => expect(deckInUse()).toBe('Triple night copy'));
        expect(onChangeOptions).toHaveBeenCalledTimes(1);
    });

    it('invites to make a first deck', async () => {
        presets = [];
        await renderSheet();
        expect(screen.getByText('No decks of your own yet.')).toBeInTheDocument();
        click('Make your first deck');
        await sheetOnTop('New deck');
    });

    it('says when the decks can\'t be loaded, and loads them on request', async () => {
        isListBroken = true;
        await renderSheet({ ...DEFAULTS, ...optionsWith({ TIMES_3: 4 }) });
        expect(await screen.findByRole('alert')).toHaveTextContent('Couldn\'t load your saved decks.');
        // The room's deck may well be a saved one, so it isn't called unsaved.
        expect(screen.queryByText('Unsaved deck')).toBeNull();
        expect(tileNames('Built-in decks')).toEqual(['Standard', 'Plus and minus']);

        isListBroken = false;
        click('Try again');
        await screen.findByRole('listitem', { name: 'Triple night' });
        expect(screen.queryByRole('alert')).toBeNull();
        expect(deckInUse()).toBe('Triple night');
    });

    it('takes no more decks at the limit, and says why', async () => {
        presets = [];
        for (let number = 1; number <= LIMITS.MAX_PRESETS_PER_GAME; number += 1) {
            presets.push({ id: `deck-${number}`, name: `Deck ${number}`, options: optionsWith({ PLUS_1: number }) });
        }
        await renderSheet({ ...DEFAULTS, ...optionsWith({ PLUS_1: 99 }) });
        expect(screen.getByText(/the most you can keep. Delete one to make room/)).toBeInTheDocument();
        for (const name of ['New deck', 'Duplicate Deck 2', 'Duplicate Standard', 'Save this deck']) {
            expect(screen.getByRole('button', { name })).toBeDisabled();
        }

        click('Delete Deck 2');
        await waitFor(() => expect(screen.getByRole('button', { name: 'New deck' })).toBeEnabled());
    });
});

describe('managing a saved deck', () => {
    it('duplicates a deck with the cards it deals, under a free name', async () => {
        await renderSheet();
        click('Duplicate Wild west');
        await waitFor(() => expect(tile('Wild west copy')).toHaveFocus());
        click('Duplicate Standard');
        await waitFor(() => expect(tile('Standard copy')).toHaveFocus());
        expect(changes()).toEqual([
            { method: 'POST', id: undefined, body: { name: 'Wild west copy', options: { stepCards: false, deck: { ...ORDINARY, PLUS_1: 60 } } } },
            { method: 'POST', id: undefined, body: { name: 'Standard copy', options: { stepCards: false, deck: ORDINARY } } },
        ]);
    });

    it('renames a deck without sending its cards', async () => {
        const onChangeOptions = await renderSheet();
        click('Rename Wild west');
        await sheetOnTop('Rename Wild west');
        expect(screen.getByLabelText('Deck name')).toHaveValue('Wild west');
        type('Deck name', '  Far   west ');
        click('Rename');
        await gallery();
        expect(tileNames('Your decks')).toEqual(['Far west', 'Triple night']);
        expect(changes()).toEqual([{ method: 'PATCH', id: 'west', body: { name: 'Far west' } }]);
        expect(onChangeOptions).not.toHaveBeenCalled();
    });

    it('keeps the name sheet open with the reason when the name is taken', async () => {
        await renderSheet();
        click('Rename Wild west');
        await sheetOnTop('Rename Wild west');
        type('Deck name', ' ');
        expect(screen.getByRole('button', { name: 'Rename' })).toBeDisabled();
        type('Deck name', 'Triple night');
        click('Rename');
        expect(await screen.findByRole('alert')).toHaveTextContent('You already have one called "Triple night".');
        expect(screen.getByLabelText('Deck name')).toHaveValue('Triple night');
        expect(presets.map((preset) => preset.name)).toEqual(['Triple night', 'Wild west']);
    });

    it('deletes a deck, and brings back exactly what was stored', async () => {
        presets = [...presets, { id: 'old', name: 'Old', options: { stepCards: true } }];
        await renderSheet();
        click('Delete Old');
        await waitFor(() => expect(tileNames('Your decks')).toEqual(['Triple night', 'Wild west']));
        expect(screen.getByRole('heading', { name: /^Your decks/ })).toHaveFocus();
        expect(presets).toHaveLength(2);

        fireEvent.click(await screen.findByText('Undo'));
        await waitFor(() => expect(tileNames('Your decks')).toEqual(['Old', 'Triple night', 'Wild west']));
        expect(presets.at(-1)).toMatchObject({ name: 'Old', options: { stepCards: true } });
        expect(presets.at(-1).options).not.toHaveProperty('deck');
    });

    it('brings back a deleted deck that was saved with wilds with as many +1s', async () => {
        presets = [{ id: 'old', name: 'Old', options: { stepCards: true, deck: OLD_DECK } }];
        await renderSheet();
        click('Delete Old');
        fireEvent.click(await screen.findByText('Undo'));
        await screen.findByRole('listitem', { name: 'Old' });
        expect(presets).toEqual([{ id: expect.any(String), name: 'Old', options: optionsWith({}) }]);
    });

    it('can try an undo again after the reason it was refused is gone', async () => {
        await renderSheet();
        click('Delete Wild west');
        const undo = await screen.findByText('Undo');
        answerNextChange = refusal(409, ERROR_CODE.PRESET_NAME_TAKEN, 'You already have one called "Wild west".');
        fireEvent.click(undo);
        expect(await screen.findByText('You already have one called "Wild west".')).toBeInTheDocument();
        fireEvent.click(screen.getByText('Try again'));
        await screen.findByRole('listitem', { name: 'Wild west' });
    });

    it('leaves the room its cards when the deck in use is deleted, as a deck that can be saved', async () => {
        const onChangeOptions = await renderSheet({ ...DEFAULTS, ...optionsWith({ TIMES_3: 4 }) });
        expect(deckInUse()).toBe('Triple night');
        click('Delete Triple night');
        await waitFor(() => expect(deckInUse()).toBe('Unsaved deck'));
        expect(tile('Unsaved deck')).toHaveTextContent('184 cards');
        expect(tileNames('Unsaved and built-in decks')).toEqual(['Unsaved deck', 'Standard', 'Plus and minus']);

        click('Save this deck');
        await sheetOnTop('Save this deck');
        type('Deck name', 'Saved again');
        click('Save');
        await waitFor(() => expect(deckInUse()).toBe('Saved again'));
        expect(screen.queryByText('Unsaved deck')).toBeNull();
        expect(presets.at(-1)).toMatchObject({ name: 'Saved again', options: optionsWith({ TIMES_3: 4 }) });
        expect(onChangeOptions).not.toHaveBeenCalled();
    });

    it('drops a deck that turns out to be deleted on another device', async () => {
        await renderSheet();
        presets = presets.filter((preset) => preset.id !== 'west');
        click('Duplicate Triple night');
        await waitFor(() => expect(tileNames('Your decks')).toEqual(['Triple night', 'Triple night copy']));

        presets = presets.filter((preset) => preset.id !== 'night');
        click('Delete Triple night');
        expect(await screen.findByText('You have no such preset')).toBeInTheDocument();
        await waitFor(() => expect(tileNames('Your decks')).toEqual(['Triple night copy']));
    });

    it('keeps a deck the server won\'t delete, and says so', async () => {
        await renderSheet();
        answerNextChange = () => {
            throw new TypeError('Failed to fetch');
        };
        click('Delete Wild west');
        expect(await screen.findByText(/Can't reach the server/)).toBeInTheDocument();
        expect(tileNames('Your decks')).toEqual(['Triple night', 'Wild west']);
    });
});

describe('the deck editor', () => {
    const total = () => Number(document.querySelector('.dk-total b').textContent);

    async function openEditor(button, title = 'Edit deck') {
        click(button);
        await sheetOnTop(title);
    }

    it('starts a new deck from the standard one, and changes nothing until it is saved', async () => {
        const onChangeOptions = await renderSheet();
        await openEditor('New deck', 'New deck');
        expect(total()).toBe(162);
        click('Less 5 cards');
        click('More +1 cards');
        click('More +1 cards');
        type('7 cards', '20');
        expect(total()).toBe(171);
        expect(changes()).toEqual([]);

        type('Deck name', ' Friday  special ');
        click('Save');
        await gallery();
        expect(changes()).toEqual([
            { method: 'POST', id: undefined, body: { name: 'Friday special', options: { stepCards: false, deck: { ...ORDINARY, NUMBER_5: 11, PLUS_1: 20, NUMBER_7: 20 } } } },
        ]);
        expect(tileNames('Your decks')).toEqual(['Friday special', 'Triple night', 'Wild west']);
        expect(tile('Friday special')).toHaveFocus();
        expect(onChangeOptions).not.toHaveBeenCalled();
        expect(deckInUse()).toBe('Standard');
    });

    it('adds Swap on its own, saves it in a deck and can turn it back off', async () => {
        const onChangeOptions = await renderSheet();
        await openEditor('New deck', 'New deck');
        expect(screen.getByLabelText('Swap cards')).toHaveValue('0');
        type('Swap cards', '4');
        expect(total()).toBe(166);
        type('Deck name', 'Fresh hand');
        click('Save and use');
        await gallery();
        await waitFor(() => expect(deckInUse()).toBe('Fresh hand'));
        expect(onChangeOptions).toHaveBeenCalledWith({ stepCards: true, deck: { ...ORDINARY, SWAP: 4 } });
        expect(chart('Fresh hand')).toHaveAccessibleName('12 of each number, 18 of +1, 4 of Swap');

        await openEditor('Edit Fresh hand');
        expect(screen.getByLabelText('Swap cards')).toHaveValue('4');
        type('Swap cards', '0');
        expect(total()).toBe(162);
        click('Save');
        await waitFor(() => expect(onChangeOptions).toHaveBeenLastCalledWith({ stepCards: false, deck: ORDINARY }));
    });

    it('saves and uses a deck in one step', async () => {
        const onChangeOptions = await renderSheet();
        await openEditor('Edit Wild west');
        type('+1 cards', '40');
        click('Save and use');
        await waitFor(() => expect(deckInUse()).toBe('Wild west'));
        const saved = { stepCards: false, deck: { ...ORDINARY, PLUS_1: 40 } };
        expect(changes()).toEqual([{ method: 'PATCH', id: 'west', body: { name: 'Wild west', options: saved } }]);
        expect(onChangeOptions.mock.calls).toEqual([[saved]]);
    });

    it('gives the room the new cards when the deck it plays is saved', async () => {
        const onChangeOptions = await renderSheet({ ...DEFAULTS, ...optionsWith({ TIMES_3: 4 }) });
        await openEditor('Edit Triple night');
        expect(screen.getByText('In use: the room gets your changes too.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Save and use' })).toBeNull();
        click('More ×3 cards');
        click('Save');
        await waitFor(() => expect(tile('Triple night')).toHaveTextContent('185 cards'));
        expect(onChangeOptions.mock.calls).toEqual([[optionsWith({ TIMES_3: 5 })]]);
        await waitFor(() => expect(deckInUse()).toBe('Triple night'));
    });

    it('leaves the room alone when another deck is saved', async () => {
        const onChangeOptions = await renderSheet();
        await openEditor('Edit Triple night');
        click('Less +2 cards');
        click('Save');
        await waitFor(() => expect(tile('Triple night')).toHaveTextContent('183 cards'));
        expect(onChangeOptions).not.toHaveBeenCalled();
        expect(deckInUse()).toBe('Standard');
    });

    it('adds special cards by operation and amount, one more copy at a time', async () => {
        await renderSheet();
        await openEditor('New deck', 'New deck');
        const operations = within(screen.getByRole('group', { name: 'Operation' })).getAllByRole('button');
        expect(operations.slice(0, 5).map((button) => button.textContent)).toEqual(['+', '−', '×', '÷', '±']);
        expect(operations.slice(5)).toEqual([screen.getByRole('button', { name: 'times or divide' })]);
        click('times');
        type('Amount', '100');
        expect(screen.getByLabelText('Amount')).toHaveValue(String(MAX_AMOUNT));
        type('Amount', '12');
        click('Add ×12');
        click('Add ×12');
        expect(screen.getByLabelText('×12 cards')).toHaveValue('2');
        expect(screen.getByText('2 of ×12 in the deck')).toBeInTheDocument();
        click('divide');
        type('Amount', '3');
        click('Add ÷3');
        expect(total()).toBe(165);
        click('plus or minus');
        click('Add ±3');
        expect(screen.getByText('1 of ±3 in the deck')).toBeInTheDocument();
        expect(screen.getByLabelText('±3 cards')).toHaveValue('1');
        click('times or divide');
        click('Add times or divide 3');
        expect(screen.getByText('1 of ×÷3 in the deck')).toBeInTheDocument();
        expect(screen.getByLabelText('times or divide 3 cards')).toHaveValue('1');
        expect(total()).toBe(167);

        click('Remove ×12 cards');
        expect(screen.queryByLabelText('×12 cards')).toBeNull();
        expect(screen.getByRole('region', { name: 'Special cards' })).toHaveFocus();
        type('Deck name', 'Thirds');
        click('Save');
        await gallery();
        expect(presets.at(-1)).toMatchObject({ name: 'Thirds', options: { stepCards: true, deck: { ...ORDINARY, DIVIDE_3: 1, PLUS_OR_MINUS_3: 1, TIMES_OR_DIVIDE_3: 1 } } });
        expect(chart('Thirds')).toHaveAccessibleName('12 of each number, 18 of +1, 1 of ÷3, 1 of ±3, 1 of times or divide 3');
    });

    it('makes a +1 as one more of those every deck has', async () => {
        await renderSheet();
        await openEditor('New deck', 'New deck');
        type('Amount', '1');
        expect(screen.getByText('18 of +1 in the deck')).toBeInTheDocument();
        click('Add +1');
        expect(screen.getByText('19 of +1 in the deck')).toBeInTheDocument();
        expect(total()).toBe(163);
        // The one count, among the special cards and not the numbers.
        const specialCards = within(screen.getByRole('region', { name: 'Special cards' }));
        expect(specialCards.getAllByRole('listitem')).toHaveLength(1);
        expect(specialCards.getByLabelText('+1 cards')).toHaveValue('19');
        expect(specialCards.queryByRole('button', { name: 'Remove +1 cards' })).toBeNull();
        expect(within(screen.getByRole('region', { name: 'Numbers' })).queryByLabelText('+1 cards')).toBeNull();

        type('Deck name', 'One more');
        click('Save');
        await gallery();
        expect(changes()[0].body.options).toEqual({ stepCards: false, deck: { ...ORDINARY, PLUS_1: 19 } });
    });

    it('opens a deck saved with wilds with as many +1s, and saves it that way', async () => {
        presets = [{ id: 'old', name: 'Old', options: { stepCards: true, deck: { ...OLD_DECK, WILD: 30 } } }];
        await renderSheet();
        await openEditor('Edit Old');
        expect(total()).toBe(192);
        expect(screen.getByLabelText('+1 cards')).toHaveValue('30');
        click('Close');
        // Nothing was changed, so nothing is asked.
        await gallery();

        await openEditor('Edit Old');
        click('More +1 cards');
        click('Save');
        await gallery();
        expect(changes()).toEqual([{ method: 'PATCH', id: 'old', body: { name: 'Old', options: optionsWith({ PLUS_1: 31 }) } }]);
    });

    it('turns the special cards off with the last of them', async () => {
        await renderSheet();
        await openEditor('Edit Triple night');
        for (const card of ['+2', '−1', '×3']) {
            type(`${card} cards`, '0');
        }
        // Still listed, so a slip of the finger can be put right.
        expect(screen.getByLabelText('×3 cards')).toHaveValue('0');
        click('Save');
        await gallery();
        expect(changes()[0].body.options).toEqual({ stepCards: false, deck: ORDINARY });
    });

    it('takes a typed count up to what fits, and goes back from an empty field', async () => {
        await renderSheet();
        await openEditor('New deck', 'New deck');
        const plusOnes = screen.getByLabelText('+1 cards');
        type('+1 cards', '');
        expect(plusOnes).toHaveValue('');
        expect(total()).toBe(162);
        fireEvent.blur(plusOnes);
        expect(plusOnes).toHaveValue('18');

        type('+1 cards', '12 cards');
        expect(plusOnes).toHaveValue('12');
        type('+1 cards', '9999');
        expect(plusOnes).toHaveValue('856');
        expect(screen.getByText(/of 1000 cards · full/)).toBeInTheDocument();

        // Full: nothing goes in until something comes out.
        click('More 5 cards');
        click('Add +3');
        expect(total()).toBe(1000);
        click('Less +1 cards');
        click('Add +3');
        expect(screen.getByLabelText('+3 cards')).toHaveValue('1');
    });

    it('warns about an unbalanced deck, and balances +2 and −1 in one tap', async () => {
        await renderSheet();
        await openEditor('Edit Wild west');
        const advice = screen.getByRole('status');
        expect(advice).toBeEmptyDOMElement();
        type('7 cards', '0');
        expect(advice).toHaveTextContent('No cards numbered 7');
        type('7 cards', '12');
        type('Amount', '2');
        click('Add +2');
        type('+2 cards', '24');
        expect(advice).toHaveTextContent('Too many +2s');

        // Other special cards move the piles too, so +2 and −1 alone can't put that right.
        click('times');
        click('Add ×2');
        expect(advice).toHaveTextContent('The special cards move piles forward');
        expect(screen.queryByRole('button', { name: 'Balance +2 and −1' })).toBeNull();

        click('Remove ×2 cards');
        click('Balance +2 and −1');
        expect(advice).toBeEmptyDOMElement();
        expect(Number(screen.getByLabelText('−1 cards').value)).toBeGreaterThan(0);
    });

    it('asks for a name before it saves', async () => {
        await renderSheet();
        await openEditor('New deck', 'New deck');
        click('Save and use');
        expect(screen.getByRole('alert')).toHaveTextContent('Give the deck a name first.');
        expect(screen.getByLabelText('Deck name')).toHaveFocus();
        expect(changes()).toEqual([]);
        type('Deck name', 'N');
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('keeps the draft and says why when saving fails', async () => {
        const onChangeOptions = await renderSheet();
        await openEditor('New deck', 'New deck');
        type('+1 cards', '33');
        type('Deck name', 'Triple night');
        click('Save and use');
        expect(await screen.findByRole('alert')).toHaveTextContent('You already have one called "Triple night".');
        expect(screen.getByLabelText('Deck name')).toHaveFocus();

        type('Deck name', 'Thirty-three');
        answerNextChange = refusal(400, ERROR_CODE.BAD_OPTIONS, 'The deck is too small for 2 players');
        click('Save and use');
        expect(await screen.findByRole('alert')).toHaveTextContent('The deck is too small for 2 players');

        answerNextChange = () => {
            throw new TypeError('Failed to fetch');
        };
        click('Save and use');
        await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Can\'t reach the server'));
        expect(screen.getByLabelText('+1 cards')).toHaveValue('33');
        expect(onChangeOptions).not.toHaveBeenCalled();

        click('Save and use');
        await waitFor(() => expect(deckInUse()).toBe('Thirty-three'));
        expect(onChangeOptions.mock.calls).toEqual([[{ stepCards: false, deck: { ...ORDINARY, PLUS_1: 33 } }]]);
    });

    it('saves a deck that was deleted on another device meanwhile as a new one', async () => {
        await renderSheet();
        await openEditor('Edit Wild west');
        presets = presets.filter((preset) => preset.id !== 'west');
        type('+1 cards', '61');
        click('Save');
        await gallery();
        expect(tile('Wild west')).toHaveTextContent('205 cards');
        expect(presets.at(-1)).toMatchObject({ name: 'Wild west', options: { deck: { PLUS_1: 61 } } });
    });

    it('asks before it drops changes, and only then', async () => {
        await renderSheet();
        await openEditor('Edit Wild west');
        click('More +1 cards');
        click('Less +1 cards');
        click('Close');
        await gallery();

        await openEditor('Edit Wild west');
        click('More +1 cards');
        fireEvent.keyDown(document.activeElement, { key: 'Escape' });
        await sheetOnTop('Discard your changes?');
        click('Keep editing');
        await sheetOnTop('Edit deck');
        expect(screen.getByLabelText('+1 cards')).toHaveValue('61');

        click('Close');
        await sheetOnTop('Discard your changes?');
        click('Discard');
        await gallery();
        expect(changes()).toEqual([]);

        // The next visit starts from the deck, not from what was dropped.
        await openEditor('Edit Wild west');
        expect(screen.getByLabelText('+1 cards')).toHaveValue('60');
    });
});
