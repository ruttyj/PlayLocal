// The PlayDeal table driven against the real engine: every tap goes through legalMoves to a
// command the engine dispatches, and the next render shows the engine's new view.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PlayDealTable } from '@/games/playdeal/PlayDealTable.jsx';
import { buildMatch, cardIdIn, matchUpdate, playersFor } from './fixture.js';
import { dragCard } from '../dragCard.js';

// --- Harness ------------------------------------------------------------------------

/**
 * Renders the table for one seat of a shared runtime. sendCommand dispatches to the engine
 * and throws like the server would on a refusal. show(seat) switches whose phone we look at.
 */
function renderTable(runtime, seat, playerCount = 2, onPlayedThrough = undefined) {
    let lastEvents = [];
    let currentSeat = seat;
    const sent = [];

    // Like the server: the command must not name a player, and the sender's seat is added.
    async function sendCommand(command) {
        if (command.playerId !== undefined) {
            throw new Error('A command must not carry a playerId: the server sets it');
        }
        const result = runtime.dispatch({ ...command, playerId: currentSeat });
        if (!result.ok) {
            throw Object.assign(new Error(result.error.message), { gameError: result.error });
        }
        sent.push({ ...command, playerId: currentSeat });
        lastEvents = result.events;
        rerenderTable();
    }

    function element() {
        return (
            <PlayDealTable
                key={currentSeat}
                match={matchUpdate(runtime, currentSeat, lastEvents, sent.length)}
                players={playersFor(currentSeat, playerCount)}
                me={`p${currentSeat}`}
                sendCommand={sendCommand}
                readOnly={false}
                onPlayedThrough={onPlayedThrough}
            />
        );
    }

    const utils = render(element());
    function rerenderTable() {
        utils.rerender(element());
    }

    return {
        sent,
        show(nextSeat) {
            currentSeat = nextSeat;
            lastEvents = [];
            rerenderTable();
        },
    };
}

async function tap(element) {
    await act(async () => {
        fireEvent.click(element);
    });
}

function handCard(name) {
    return within(screen.getByRole('group', { name: 'Your hand' })).getByRole('button', { name: new RegExp(name) });
}

// --- Tests --------------------------------------------------------------------------------

describe('PlayDeal table', () => {
    it('banks a card straight away', async () => {
        const { runtime, state } = buildMatch({ drawn: true, hands: { 1: ['CASH_3', 'NOPE'] } });
        const table = renderTable(runtime, 1);

        await tap(handCard('Money 3'));
        await tap(screen.getByRole('button', { name: /Your bank, 0: bank it here/ }));

        expect(table.sent).toEqual([{ type: 'bankCard', playerId: 1, cardId: cardIdIn(state, 'bank:1', 'CASH_3') }]);
        expect(screen.getByRole('button', { name: /Your bank, 3/ })).toBeInTheDocument();
    });

    it('banks a card dragged onto the glowing bank', async () => {
        const { runtime, state } = buildMatch({ drawn: true, hands: { 1: ['CASH_3', 'NOPE'] } });
        const table = renderTable(runtime, 1);

        // On the first move the table hasn't redrawn the pick-up yet, so the bank isn't glowing.
        await dragCard(handCard('Money 3'), () => screen.queryByRole('button', { name: /Your bank, 0: bank it here/ }));

        expect(table.sent).toEqual([{ type: 'bankCard', playerId: 1, cardId: cardIdIn(state, 'bank:1', 'CASH_3') }]);
        expect(screen.getByRole('button', { name: /Your bank, 3/ })).toBeInTheDocument();
    });

    it('puts a card dropped away from any glowing place back, unselected and unsent', async () => {
        const { runtime } = buildMatch({ drawn: true, hands: { 1: ['CASH_3', 'NOPE'] } });
        const table = renderTable(runtime, 1);

        await dragCard(handCard('Money 3'), () => null);

        expect(table.sent).toEqual([]);
        expect(handCard('Money 3')).toHaveAttribute('aria-pressed', 'false');
        expect(screen.getByRole('button', { name: /Your bank, 0$/ })).toBeInTheDocument();
    });

    it('draws from the pulsing phase ring', async () => {
        const { runtime } = buildMatch({ hands: { 1: ['CASH_1'] } });
        renderTable(runtime, 1);
        expect(screen.getByRole('button', { name: 'Draw' })).toHaveAttribute('data-pulse');
    });

    it('ends the turn by itself once the plays run out', async () => {
        localStorage.removeItem('playdeal.autoEndTurn');
        const { runtime, state } = buildMatch({ drawn: true, options: { actionsPerTurn: 1 }, hands: { 1: ['CASH_3', 'CASH_1'] } });
        const table = renderTable(runtime, 1);

        await tap(handCard('Money 3'));
        await tap(screen.getByRole('button', { name: /Your bank, 0: bank it here/ }));

        expect(table.sent).toEqual([{ type: 'bankCard', playerId: 1, cardId: cardIdIn(state, 'bank:1', 'CASH_3') }]);
        await waitFor(() => expect(table.sent[1]).toMatchObject({ type: 'endTurn' }), { timeout: 2000 });
        expect(runtime.view(1).turn.playerId).toBe(2);
    });

    it('ends the turn by itself on a page opened with no plays left', async () => {
        const { runtime, state } = buildMatch({ drawn: true, options: { actionsPerTurn: 1 }, hands: { 1: ['CASH_3', 'CASH_1'] } });
        runtime.dispatch({ type: 'bankCard', playerId: 1, cardId: cardIdIn(state, 'hand:1', 'CASH_3') });
        const table = renderTable(runtime, 1);

        await waitFor(() => expect(table.sent[0]).toMatchObject({ type: 'endTurn' }), { timeout: 2000 });
    });

    it('leaves ending the turn to the other device when the last play was made there', async () => {
        const { runtime, state } = buildMatch({ drawn: true, options: { actionsPerTurn: 1 }, hands: { 1: ['CASH_3', 'CASH_1'] } });
        const table = renderTable(runtime, 1);

        runtime.dispatch({ type: 'bankCard', playerId: 1, cardId: cardIdIn(state, 'hand:1', 'CASH_3') });
        table.show(1);
        expect(screen.getByRole('button', { name: /Your bank, 3/ })).toBeInTheDocument();
        await act(() => new Promise((resolve) => setTimeout(resolve, 1000)));

        expect(table.sent).toEqual([]);
        expect(runtime.view(1).turn.playerId).toBe(1);
    });

    it('keeps the turn open with auto-end off, and the End turn ring pulses instead', async () => {
        localStorage.removeItem('playdeal.autoEndTurn');
        const { runtime } = buildMatch({ drawn: true, options: { actionsPerTurn: 1 }, hands: { 1: ['CASH_3', 'CASH_1'] } });
        const table = renderTable(runtime, 1);

        const toggle = screen.getByRole('button', { name: 'Auto-end turn' });
        expect(toggle).toHaveAttribute('aria-pressed', 'true');
        await tap(toggle);
        expect(toggle).toHaveAttribute('aria-pressed', 'false');
        expect(localStorage.getItem('playdeal.autoEndTurn')).toBe('off');

        await tap(handCard('Money 3'));
        await tap(screen.getByRole('button', { name: /Your bank, 0: bank it here/ }));
        await act(() => new Promise((resolve) => setTimeout(resolve, 1000)));

        expect(table.sent).toHaveLength(1);
        expect(screen.getByRole('button', { name: 'End turn' })).toHaveAttribute('data-pulse');
        localStorage.removeItem('playdeal.autoEndTurn');
    });

    it('dims the phase ring out of turn, and a tap on it sends nothing', async () => {
        const { runtime } = buildMatch({ hands: { 2: ['CASH_1'] } });
        const table = renderTable(runtime, 2);

        const ring = screen.getByRole('button', { name: 'Waiting on Jo' });
        expect(ring).toHaveAttribute('aria-disabled', 'true');
        await tap(ring);
        expect(table.sent).toEqual([]);
    });

    it('draws from the turn bar', async () => {
        const { runtime } = buildMatch({ hands: { 1: ['CASH_1'] } });
        const table = renderTable(runtime, 1);
        await tap(screen.getByRole('button', { name: 'Draw' }));
        expect(table.sent[0].type).toBe('drawCards');
        expect(screen.getByText(/Your turn · 3 plays left/)).toBeInTheDocument();
    });

    it('charges rent in three taps and a confirm, and the target pays from a sheet', async () => {
        const { runtime } = buildMatch({
            drawn: true,
            hands: { 1: ['SUPER_RENT'] },
            banks: { 2: ['CASH_2', 'CASH_5'] },
            collections: { 1: [['PROPERTY_RED_1', 'PROPERTY_RED_2']] },
        });
        const table = renderTable(runtime, 1);

        await tap(handCard('Rent card'));
        expect(screen.getByText('Tap your bank or a district')).toBeInTheDocument();
        await tap(screen.getByRole('button', { name: 'Old Town district' }));
        await tap(screen.getByRole('button', { name: /^Mia:/ }));
        expect(screen.getByText('Mia pays you 3 rent for Old Town?')).toBeInTheDocument();
        await tap(screen.getByRole('button', { name: 'Charge rent' }));
        expect(table.sent[0]).toMatchObject({ type: 'playAction', collectionId: 1, targetPlayerId: 2 });

        table.show(2);
        const sheet = await screen.findByRole('dialog');
        expect(within(sheet).getByText('Pay Jo 3')).toBeInTheDocument();
        // The suggestion (the 5 alone) is pre-selected; picking the 2 as well makes a spare card.
        await tap(within(sheet).getByRole('button', { name: 'Money 2' }));
        expect(within(sheet).getByText(/One card is spare/)).toBeInTheDocument();
        await tap(within(sheet).getByRole('button', { name: 'Money 5' }));
        expect(within(sheet).getByText('1 more to go')).toBeInTheDocument();
        await tap(within(sheet).getByRole('button', { name: 'Money 5' }));
        await tap(within(sheet).getByRole('button', { name: 'Money 2' }));
        await tap(within(sheet).getByRole('button', { name: 'Pay 5' }));

        expect(table.sent[1]).toMatchObject({ type: 'pay', playerId: 2 });
        expect(runtime.view(1).players[0].bank).toHaveLength(1);
    });

    it('steals with a Nope chain, then places the stolen card', async () => {
        const { runtime } = buildMatch({
            drawn: true,
            hands: { 1: ['STEAL_PROPERTY', 'NOPE'], 2: ['NOPE'] },
            collections: { 2: [['PROPERTY_GREEN_1']] },
        });
        const table = renderTable(runtime, 1);

        await tap(handCard('Steal Property'));
        // Mia's table opens by itself because her property is the target.
        expect(screen.getByRole('region', { name: "Mia's table" })).toBeInTheDocument();
        await tap(screen.getByRole('button', { name: /Fernwood Estate/ }));
        await tap(screen.getByRole('button', { name: 'Steal it' }));

        table.show(2);
        let sheet = await screen.findByRole('dialog');
        expect(within(sheet).getByText('Jo is stealing your Fernwood Estate')).toBeInTheDocument();
        await tap(within(sheet).getByRole('button', { name: /Nope it/ }));

        table.show(1);
        sheet = await screen.findByRole('dialog');
        expect(within(sheet).getByText('Mia said Nope')).toBeInTheDocument();
        await tap(within(sheet).getByRole('button', { name: /Nope it/ }));

        table.show(2);
        sheet = await screen.findByRole('dialog');
        expect(within(sheet).getByText('Jo said Nope back')).toBeInTheDocument();
        await tap(within(sheet).getByRole('button', { name: 'Let it happen' }));

        table.show(1);
        expect(screen.getByText(/From Mia · tap to place/)).toBeInTheDocument();
        await tap(screen.getByRole('button', { name: /Fernwood Estate/ }));
        await tap(screen.getByRole('button', { name: /New district/ }));
        expect(table.sent.map((command) => command.type)).toEqual(['playAction', 'sayNo', 'sayNo', 'giveIn', 'placeProperty']);
        expect(runtime.view(1).players[0].collections).toHaveLength(1);
    });

    it('pulses the received cards until one is picked up, and places one dragged to a new district', async () => {
        const { runtime } = buildMatch({
            drawn: true,
            hands: { 1: ['STEAL_PROPERTY'], 2: [] },
            collections: { 2: [['PROPERTY_GREEN_1']] },
        });
        const table = renderTable(runtime, 1);
        await tap(handCard('Steal Property'));
        await tap(screen.getByRole('button', { name: /Fernwood Estate/ }));
        await tap(screen.getByRole('button', { name: 'Steal it' }));
        table.show(2);
        await tap(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Let it happen' }));
        table.show(1);

        const tray = screen.getByText(/From Mia · tap to place/).parentElement;
        expect(tray).toHaveAttribute('data-waiting');
        const received = within(tray).getByRole('button', { name: /Fernwood Estate/ });
        await dragCard(received, () => screen.queryByRole('button', { name: /New district/ }));

        expect(table.sent.map((command) => command.type)).toEqual(['playAction', 'giveIn', 'placeProperty']);
        expect(runtime.view(1).players[0].collections).toHaveLength(1);
        expect(screen.queryByText(/From Mia · tap to place/)).not.toBeInTheDocument();
    });

    it('swaps in two taps, flips a wild from a verb chip, and builds a house', async () => {
        const { runtime } = buildMatch({
            drawn: true,
            options: { actionsPerTurn: 5 },
            hands: { 1: ['SWAP_PROPERTY', 'WILD_PROPERTY_RED_YELLOW', 'HOUSE'] },
            collections: { 1: [['PROPERTY_ORANGE_1'], ['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2']], 2: [['PROPERTY_CYAN_1']] },
        });
        const table = renderTable(runtime, 1);

        await tap(handCard('Wild property'));
        await tap(screen.getByRole('button', { name: 'Flip to Market Quarter' }));
        expect(table.sent[0]).toMatchObject({ type: 'flipWild' });

        await tap(handCard('House'));
        await tap(screen.getByRole('button', { name: 'Summit Heights district' }));
        expect(table.sent[1]).toMatchObject({ type: 'addBuilding', collectionId: 2 });

        await tap(handCard('Swap Properties'));
        await tap(screen.getByRole('button', { name: /Tidepool Pier/ }));
        expect(screen.getByText('Step 2')).toBeInTheDocument();
        await tap(screen.getByRole('button', { name: /Cider Mill/ }));
        expect(screen.getByText("Swap your Cider Mill for Mia's Tidepool Pier?")).toBeInTheDocument();
        await tap(screen.getByRole('button', { name: 'Swap' }));
        expect(table.sent[2]).toMatchObject({ type: 'playAction', offeredCardId: expect.any(Number), targetCardId: expect.any(Number) });
    });

    it('names the district a super wild sits in', () => {
        const { runtime } = buildMatch({ drawn: true, collections: { 1: [['PROPERTY_RED_1', 'SUPER_WILD_PROPERTY']] } });
        renderTable(runtime, 1);
        expect(screen.getByRole('button', { name: 'Super wild property, Old Town, no bank value' })).toBeInTheDocument();
    });

    it('plays a big moment out before telling the shell the update has been played', async () => {
        const onPlayedThrough = vi.fn();
        const { runtime } = buildMatch({
            drawn: true,
            hands: { 1: ['PROPERTY_RED_3'] },
            collections: { 1: [['PROPERTY_RED_1', 'PROPERTY_RED_2']] },
        });
        renderTable(runtime, 1, 2, onPlayedThrough);
        expect(onPlayedThrough).toHaveBeenLastCalledWith(0);

        await tap(handCard('Ember Lane'));
        await tap(screen.getByRole('button', { name: 'Old Town district' }));

        expect(screen.getByText('Old Town complete')).toBeInTheDocument();
        expect(onPlayedThrough).not.toHaveBeenCalledWith(1);
        await waitFor(() => expect(onPlayedThrough).toHaveBeenLastCalledWith(1), { timeout: 3000 });
    });

    it('opens the discard sheet when the hand is over the limit', async () => {
        const { runtime } = buildMatch({
            drawn: true,
            options: { maxHandSize: 2 },
            hands: { 1: ['CASH_1', 'CASH_2', 'CASH_3', 'CASH_4'] },
        });
        const table = renderTable(runtime, 1);
        await tap(screen.getByRole('button', { name: 'End turn' }));

        const sheet = await screen.findByRole('dialog');
        expect(within(sheet).getByText('Too many cards')).toBeInTheDocument();
        await tap(within(sheet).getByRole('button', { name: 'Discard 2' }));
        expect(table.sent[1]).toMatchObject({ type: 'discard' });
        expect(runtime.view(1).hand).toHaveLength(2);
    });

    it('seats five players: four opponents share the strip, and Block Party asks all four', async () => {
        const { runtime } = buildMatch({ drawn: true, players: [1, 2, 3, 4, 5], hands: { 1: ['BLOCK_PARTY'] } });
        const table = renderTable(runtime, 1, 5);

        expect(screen.getAllByRole('button', { name: /cards in hand/ })).toHaveLength(4);

        await tap(handCard('Block Party'));
        await tap(screen.getByRole('button', { name: 'Play it here' }));
        await tap(screen.getByRole('button', { name: 'Collect' }));
        expect(table.sent[0]).toEqual({ type: 'playAction', playerId: 1, cardId: expect.any(Number) });
        expect(document.querySelectorAll('.pd-banner__row')).toHaveLength(4);
    });
});
