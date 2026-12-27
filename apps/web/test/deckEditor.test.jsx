// The host's deck editor: the balance advice as pure functions, and the editor in the game sheet.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { playSkip } from '@play/game-playskip';
import { balancedStepCards, deckSize, missingNumbersWarning, stepCardWarnings } from '@/games/playskip/deckBalance.js';
import { gamePluginFor } from '@/games/registry.js';
import { GameSheet } from '@/lobby/GameSheet.jsx';

const DEFAULTS = playSkip.defaultOptions;
const withSteps = (counts) => ({ stepCards: true, deck: { ...DEFAULTS.deck, ...counts } });

describe('deck balance', () => {
    it('agrees with the default deck of the rules', () => {
        const { PLUS_2, MINUS_1 } = DEFAULTS.deck;
        expect(balancedStepCards(DEFAULTS.deck)).toEqual({ PLUS_2, MINUS_1 });
        expect(stepCardWarnings(withSteps({}))).toEqual([]);
        expect(deckSize(withSteps({}))).toBe(180);
        expect(deckSize(DEFAULTS)).toBe(162);
    });

    it('warns about each way of losing the balance, only while the cards are on', () => {
        expect(stepCardWarnings(withSteps({ MINUS_1: 0 }))[0]).toMatch(/Too many \+2s/);
        expect(stepCardWarnings(withSteps({ PLUS_2: 0 }))[0]).toMatch(/Too many −1s/);
        expect(stepCardWarnings(withSteps({ PLUS_2: 40, MINUS_1: 20 }))).toEqual([expect.stringMatching(/one card in five/)]);
        expect(stepCardWarnings({ ...withSteps({ MINUS_1: 0 }), stepCards: false })).toEqual([]);
    });

    it('allows a small change without nagging', () => {
        expect(stepCardWarnings(withSteps({ PLUS_2: 10 }))).toEqual([]);
        expect(stepCardWarnings(withSteps({ MINUS_1: 8 }))).toEqual([]);
    });

    it('balances any deck into one with nothing to warn about, inside the copy limit', () => {
        for (const copies of [3, 5, 12, 25, 40]) {
            const deck = Object.fromEntries(Object.keys(DEFAULTS.deck).map((key) => [key, copies]));
            const balanced = { ...deck, ...balancedStepCards(deck) };
            expect(stepCardWarnings({ stepCards: true, deck: balanced })).toEqual([]);
            expect(balanced.PLUS_2).toBeLessThanOrEqual(40);
            expect(playSkip.validateOptions({ stockSize: 5, stepCards: true, deck: balanced })).toBeNull();
        }
    });

    it('names numbers the deck has none of', () => {
        expect(missingNumbersWarning(DEFAULTS.deck)).toBeNull();
        expect(missingNumbersWarning({ ...DEFAULTS.deck, NUMBER_5: 0, NUMBER_7: 0 })).toMatch(/5, 7/);
    });
});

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
        const onChangeOptions = vi.fn();
        const game = {
            id: 'playskip', name: 'PlaySkip', minPlayers: 2, maxPlayers: 6, defaultOptions: DEFAULTS, plugin: gamePluginFor('playskip'),
        };
        render(
            <QueryClientProvider client={new QueryClient()}>
                <GameSheet
                    open
                    onOpenChange={() => {}}
                    games={[game]}
                    room={{ gameId: 'playskip', options }}
                    onChooseGame={() => {}}
                    onChangeOptions={onChangeOptions}
                    onChangeVoice={() => {}}
                    isBusy={false}
                    isVoiceOn={false}
                />
            </QueryClientProvider>,
        );
        await screen.findByRole('button', { name: 'Wild night' }, { timeout: 5000 });
        return onChangeOptions;
    }

    it('changes one count and sends the whole deck, hiding step cards while they are off', async () => {
        const onChangeOptions = await renderSheet();
        expect(screen.getByText('Edit deck · 162 cards')).toBeTruthy();
        expect(screen.queryByLabelText('More +2 cards')).toBeNull();

        fireEvent.click(screen.getByLabelText('Less 5 cards'));
        expect(onChangeOptions).toHaveBeenCalledWith({ deck: { ...DEFAULTS.deck, NUMBER_5: 11 } });
    });

    it('turns the step cards on from the options form', async () => {
        const onChangeOptions = await renderSheet();
        fireEvent.click(screen.getByRole('switch', { name: '+2 and −1 cards' }));
        expect(onChangeOptions).toHaveBeenCalledWith({ stepCards: true });
    });

    it('works for a room saved before the deck option existed', async () => {
        await renderSheet({ stockSize: null });
        expect(screen.getByRole('button', { name: 'Standard' }).getAttribute('aria-pressed')).toBe('true');
    });

    it('warns when the step cards are off balance, and balances them in one tap', async () => {
        const onChangeOptions = await renderSheet({ ...DEFAULTS, ...withSteps({ MINUS_1: 0 }) });
        expect(screen.getByText(/Too many \+2s/)).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Balance +2 and −1' }));
        expect(onChangeOptions).toHaveBeenCalledWith({ deck: DEFAULTS.deck });
    });

    it('picks a saved preset and the standard deck, marking the one in use', async () => {
        const onChangeOptions = await renderSheet();
        expect(screen.getByRole('button', { name: 'Standard' }).getAttribute('aria-pressed')).toBe('true');

        fireEvent.click(screen.getByRole('button', { name: 'Wild night' }));
        expect(onChangeOptions).toHaveBeenLastCalledWith(withSteps({ WILD: 30 }));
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
