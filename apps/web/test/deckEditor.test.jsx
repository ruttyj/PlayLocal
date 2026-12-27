// The host's deck editor: the balance advice as pure functions, and the editor in the game sheet.
import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { playSkip } from '@play/game-playskip';
import { OPERATIONS } from '@play/game-playskip/special-cards';
import { balancedStepCards, deckSize, hasOnlyStepCards, missingNumbersWarning, specialCardWarnings } from '@/games/playskip/deckBalance.js';
import { gamePluginFor } from '@/games/registry.js';
import { GameSheet } from '@/lobby/GameSheet.jsx';

const DEFAULTS = playSkip.defaultOptions;
const withSteps = (counts) => ({ stepCards: true, deck: { ...DEFAULTS.deck, ...counts } });

describe('deck balance', () => {
    it('agrees with the default deck of the rules', () => {
        const { PLUS_2, MINUS_1 } = DEFAULTS.deck;
        expect(balancedStepCards(DEFAULTS.deck)).toEqual({ PLUS_2, MINUS_1 });
        expect(specialCardWarnings(withSteps({}))).toEqual([]);
        expect(deckSize(withSteps({}))).toBe(180);
        expect(deckSize(DEFAULTS)).toBe(162);
    });

    it('warns about each way of losing the balance, only while the cards are on', () => {
        expect(specialCardWarnings(withSteps({ MINUS_1: 0 }))[0]).toMatch(/Too many \+2s/);
        expect(specialCardWarnings(withSteps({ PLUS_2: 0 }))[0]).toMatch(/Too many −1s/);
        expect(specialCardWarnings(withSteps({ PLUS_2: 40, MINUS_1: 20 }))).toEqual([expect.stringMatching(/one card in five is a \+2 or −1/)]);
        expect(specialCardWarnings({ ...withSteps({ MINUS_1: 0 }), stepCards: false })).toEqual([]);
    });

    it('weighs any special card by how far it moves a pile on average', () => {
        const { PLUS_2, MINUS_1, ...ordinary } = DEFAULTS.deck;
        const warningsFor = (counts) => specialCardWarnings({ stepCards: true, deck: { ...ordinary, ...counts } });

        // ×2 pulls 5 ahead and ÷2 holds back 4.3, so eight and nine of them all but cancel out.
        expect(warningsFor({ TIMES_2: 8, DIVIDE_2: 9 })).toEqual([]);
        expect(warningsFor({ TIMES_2: 8 })).toEqual([expect.stringMatching(/special cards.* fill faster/)]);
        expect(warningsFor({ DIVIDE_2: 9 })).toEqual([expect.stringMatching(/special cards.* sliding back/)]);
        // A ×12 pulls 65 ahead, and 36 of −1 hold back 72. It would be 59.5 with the empty piles it can't go on.
        expect(warningsFor({ TIMES_12: 1, MINUS_1: 36 })).toEqual([]);
        // One bigger than ordinary for each one smaller: no drift, but too many of them.
        expect(warningsFor({ PLUS_2: 30, TIMES_1: 30 })).toEqual([expect.stringMatching(/one card in five is a special card/)]);
        expect(warningsFor({})).toEqual([]);
    });

    it('knows when +2 and −1 are the only special cards', () => {
        expect(hasOnlyStepCards(DEFAULTS.deck)).toBe(true);
        expect(hasOnlyStepCards({ ...DEFAULTS.deck, TIMES_2: 0 })).toBe(true);
        expect(hasOnlyStepCards({ ...DEFAULTS.deck, TIMES_2: 1 })).toBe(false);
    });

    it('reads a deck without +2 or −1 cards', () => {
        const { PLUS_2, MINUS_1, ...ordinary } = DEFAULTS.deck;
        expect(deckSize({ stepCards: true, deck: ordinary })).toBe(162);
        expect(balancedStepCards(ordinary)).toEqual({ PLUS_2, MINUS_1 });
    });

    it('allows a small change without nagging', () => {
        expect(specialCardWarnings(withSteps({ PLUS_2: 10 }))).toEqual([]);
        expect(specialCardWarnings(withSteps({ MINUS_1: 8 }))).toEqual([]);
    });

    it('balances any deck into one with nothing to warn about, that can be played', () => {
        for (const copies of [3, 5, 12, 25, 40]) {
            const deck = Object.fromEntries(Object.keys(DEFAULTS.deck).map((key) => [key, copies]));
            const balanced = { ...deck, ...balancedStepCards(deck) };
            expect(specialCardWarnings({ stepCards: true, deck: balanced })).toEqual([]);
            expect(playSkip.validateOptions({ ...DEFAULTS, stockSize: 5, stepCards: true, deck: balanced })).toBeNull();
        }
    });

    it('names numbers the deck has none of', () => {
        expect(missingNumbersWarning(DEFAULTS.deck)).toBeNull();
        expect(missingNumbersWarning({ ...DEFAULTS.deck, NUMBER_5: 0, NUMBER_7: 0 })).toMatch(/5, 7/);
    });
});

/** The game sheet with a room behind it that takes each change a moment later, as the server does. */
function SheetWithRoom({ startOptions, onChangeOptions }) {
    const [options, setOptions] = useState(startOptions);
    const [isBusy, setIsBusy] = useState(false);
    const game = {
        id: 'playskip', name: 'PlaySkip', minPlayers: 2, maxPlayers: 6, defaultOptions: DEFAULTS, plugin: gamePluginFor('playskip'),
    };

    async function change(changes) {
        onChangeOptions(changes);
        setIsBusy(true);
        await new Promise((resolve) => setTimeout(resolve, 5));
        setOptions((current) => ({ ...current, ...changes }));
        setIsBusy(false);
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
            isBusy={isBusy}
            isVoiceOn={false}
        />
    );
}

describe('the deck editor in the game sheet', () => {
    let presets;
    let requests;

    // The server's preset routes, in memory.
    beforeEach(() => {
        presets = [{ id: 'p1', name: 'Wild night', options: withSteps({ WILD: 30 }) }];
        requests = [];
        vi.stubGlobal('fetch', async (path, { method, body }) => {
            requests.push({ path, method, body: body && JSON.parse(body) });
            if (method === 'POST') {
                presets = [...presets, { id: 'p2', ...JSON.parse(body) }];
            } else if (method === 'DELETE') {
                presets = presets.filter((preset) => !path.endsWith(preset.id));
            }
            return new Response(JSON.stringify({ presets }));
        });
        return () => vi.unstubAllGlobals();
    });

    async function renderSheet(options = DEFAULTS) {
        // Whatever the editor sends, the game must take.
        const onChangeOptions = vi.fn((changes) => {
            expect(playSkip.validateOptions({ ...DEFAULTS, ...changes })).toBeNull();
        });
        render(
            <QueryClientProvider client={new QueryClient()}>
                <SheetWithRoom startOptions={options} onChangeOptions={onChangeOptions} />
            </QueryClientProvider>,
        );
        await screen.findByRole('button', { name: 'Wild night' }, { timeout: 5000 });
        return onChangeOptions;
    }

    /** Waits for the room's answer, after which the deck has this many cards. */
    async function expectDeckSize(size) {
        const isEnabled = () => expect(screen.getByRole('button', { name: 'Standard' }).disabled).toBe(false);
        await waitFor(isEnabled);
        expect(screen.getByText(`Edit deck · ${size} cards`, { exact: false })).toBeTruthy();
    }

    function addCard(operation, amount) {
        fireEvent.change(screen.getByLabelText('Operation'), { target: { value: operation } });
        fireEvent.change(screen.getByLabelText('Amount'), { target: { value: amount } });
        fireEvent.click(screen.getByRole('button', { name: 'Add card' }));
    }

    function typeCount(label, count) {
        const input = screen.getByLabelText(label);
        fireEvent.focus(input);
        fireEvent.change(input, { target: { value: count } });
        fireEvent.keyDown(input, { key: 'Enter' });
    }

    const countOf = (label) => screen.getByLabelText(label).value;
    const isChosen = (name) => screen.getByRole('button', { name }).getAttribute('aria-pressed') === 'true';

    it('changes one count and sends the whole deck, hiding special cards while they are off', async () => {
        const onChangeOptions = await renderSheet();
        expect(screen.getByText('Edit deck · 162 cards')).toBeTruthy();
        expect(screen.queryByLabelText('More +2 cards')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Add card' })).toBeNull();

        fireEvent.click(screen.getByLabelText('Less 5 cards'));
        expect(onChangeOptions).toHaveBeenCalledWith({ deck: { ...DEFAULTS.deck, NUMBER_5: 11 } });
    });

    it('turns the special cards on from the options form', async () => {
        const onChangeOptions = await renderSheet();
        fireEvent.click(screen.getByRole('switch', { name: 'Special cards' }));
        expect(onChangeOptions).toHaveBeenCalledWith({ stepCards: true });
        await screen.findByLabelText('+2 cards');
        expect([countOf('+2 cards'), countOf('−1 cards')]).toEqual(['12', '6']);
    });

    it('adds a card of any operation and amount, at first one copy of it', async () => {
        const onChangeOptions = await renderSheet({ ...DEFAULTS, stepCards: true });
        const offered = within(screen.getByLabelText('Operation')).getAllByRole('option').map((option) => option.value);
        expect(offered).toEqual(Object.keys(OPERATIONS));

        addCard('TIMES', '3');
        await expectDeckSize(181);
        expect(countOf('×3 cards')).toBe('1');
        expect(onChangeOptions).toHaveBeenLastCalledWith({ deck: { ...DEFAULTS.deck, TIMES_3: 1 } });

        // Listed by operation, then amount, whatever order they are added in.
        addCard('PLUS', '10');
        await expectDeckSize(182);
        const special = Object.keys(onChangeOptions.mock.lastCall[0].deck).slice(-4);
        expect(special).toEqual(['PLUS_2', 'PLUS_10', 'MINUS_1', 'TIMES_3']);
    });

    it('adds one more of a card the deck already has, keeping its count', async () => {
        const onChangeOptions = await renderSheet({ ...DEFAULTS, stepCards: true });
        addCard('PLUS', '02');
        await expectDeckSize(181);
        expect(countOf('+2 cards')).toBe('13');
        expect(onChangeOptions.mock.lastCall[0].deck).toEqual({ ...DEFAULTS.deck, PLUS_2: 13 });
    });

    it('adds nothing for an amount that is missing or out of range', async () => {
        const onChangeOptions = await renderSheet({ ...DEFAULTS, stepCards: true });
        for (const amount of ['', '0', '100', '-3', '1.5']) {
            addCard('DIVIDE', amount);
        }
        expect(onChangeOptions).not.toHaveBeenCalled();
    });

    it('takes a typed count, on Enter or on leaving the field, up to the room left in the deck', async () => {
        const onChangeOptions = await renderSheet({ ...DEFAULTS, stepCards: true });
        typeCount('+2 cards', '250');
        await expectDeckSize(418);
        expect(countOf('+2 cards')).toBe('250');

        const wilds = screen.getByLabelText('Wild cards');
        fireEvent.change(wilds, { target: { value: '9000' } });
        expect(onChangeOptions).toHaveBeenCalledTimes(1);
        fireEvent.blur(wilds);
        await expectDeckSize(1000);
        expect(countOf('Wild cards')).toBe('600');
        expect(onChangeOptions).toHaveBeenCalledTimes(2);

        // Full: nothing more goes in until something comes out.
        expect(screen.getByText(/1000 cards \(full\)/)).toBeTruthy();
        expect(screen.getByLabelText('More 5 cards').disabled).toBe(true);
        expect(screen.getByRole('button', { name: 'Add card' }).disabled).toBe(true);
        fireEvent.click(screen.getByLabelText('Less +2 cards'));
        await expectDeckSize(999);
        expect(screen.getByLabelText('More 5 cards').disabled).toBe(false);
    });

    it('sends nothing for a count left empty, unchanged or not a number', async () => {
        const onChangeOptions = await renderSheet({ ...DEFAULTS, stepCards: true });
        for (const typed of ['', '12', '012', 'abc']) {
            typeCount('+2 cards', typed);
            expect(countOf('+2 cards')).toBe('12');
        }
        expect(onChangeOptions).not.toHaveBeenCalled();
    });

    it('removes a card, and is the same deck again once it is put back', async () => {
        presets = [...presets, { id: 'p3', name: 'Steps', options: withSteps({}) }];
        const onChangeOptions = await renderSheet({ ...DEFAULTS, stepCards: true });
        await waitFor(() => expect(isChosen('Steps')).toBe(true));

        fireEvent.click(screen.getByRole('button', { name: 'Remove +2 cards' }));
        await expectDeckSize(168);
        expect(screen.queryByLabelText('+2 cards')).toBeNull();
        expect(onChangeOptions.mock.lastCall[0].deck).not.toHaveProperty('PLUS_2');
        expect(isChosen('Steps')).toBe(false);

        addCard('PLUS', '2');
        await expectDeckSize(169);
        typeCount('+2 cards', '12');
        await expectDeckSize(180);
        expect(isChosen('Steps')).toBe(true);
    });

    it('saves special cards in a preset, and brings them back with it', async () => {
        await renderSheet({ ...DEFAULTS, stepCards: true });
        addCard('DIVIDE', '3');
        await expectDeckSize(181);

        const section = within(screen.getByRole('region', { name: 'Deck presets' }));
        fireEvent.change(section.getByLabelText('Preset name'), { target: { value: 'Thirds' } });
        fireEvent.click(section.getByRole('button', { name: 'Save' }));
        await section.findByRole('button', { name: 'Thirds' });
        expect(presets.at(-1).options).toEqual(withSteps({ DIVIDE_3: 1 }));

        fireEvent.click(section.getByRole('button', { name: 'Standard' }));
        await expectDeckSize(162);
        expect(screen.queryByLabelText('÷3 cards')).toBeNull();

        fireEvent.click(section.getByRole('button', { name: 'Thirds' }));
        await expectDeckSize(181);
        expect(countOf('÷3 cards')).toBe('1');
        expect(isChosen('Thirds')).toBe(true);
    });

    it('works for a room saved before the deck option existed', async () => {
        await renderSheet({ stockSize: null });
        expect(screen.getByRole('button', { name: 'Standard' }).getAttribute('aria-pressed')).toBe('true');
    });

    it('warns when the special cards are off balance, and balances +2 and −1 in one tap', async () => {
        const onChangeOptions = await renderSheet({ ...DEFAULTS, ...withSteps({ MINUS_1: 0 }) });
        expect(screen.getByText(/Too many \+2s/)).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Balance +2 and −1' }));
        expect(onChangeOptions).toHaveBeenCalledWith({ deck: DEFAULTS.deck });
        await expectDeckSize(180);
    });

    it('offers no balancing once there are other special cards', async () => {
        await renderSheet({ ...DEFAULTS, ...withSteps({ TIMES_3: 10 }) });
        expect(screen.getByText(/special cards move piles forward/)).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Balance +2 and −1' })).toBeNull();
    });

    it('picks a saved preset and the standard deck, marking the one in use', async () => {
        const onChangeOptions = await renderSheet();
        expect(screen.getByRole('button', { name: 'Standard' }).getAttribute('aria-pressed')).toBe('true');

        fireEvent.click(screen.getByRole('button', { name: 'Wild night' }));
        expect(onChangeOptions).toHaveBeenLastCalledWith(withSteps({ WILD: 30 }));
        await expectDeckSize(192);
        fireEvent.click(screen.getByRole('button', { name: 'Standard' }));
        expect(onChangeOptions).toHaveBeenLastCalledWith({ stepCards: false, deck: DEFAULTS.deck });
    });

    it('saves the deck under a name and deletes a preset', async () => {
        await renderSheet();
        const section = within(screen.getByRole('region', { name: 'Deck presets' }));
        expect(section.getByRole('button', { name: 'Save' }).disabled).toBe(true);

        fireEvent.change(section.getByLabelText('Preset name'), { target: { value: 'Classic' } });
        fireEvent.click(section.getByRole('button', { name: 'Save' }));
        await section.findByRole('button', { name: 'Classic' });
        const saved = requests.find((request) => request.method === 'POST');
        expect(saved).toEqual({
            path: '/api/presets/playskip', method: 'POST', body: { name: 'Classic', options: { stepCards: false, deck: DEFAULTS.deck } },
        });

        fireEvent.click(section.getByLabelText('Delete preset Wild night'));
        await waitFor(() => expect(section.queryByRole('button', { name: 'Wild night' })).toBeNull());
    });
});
