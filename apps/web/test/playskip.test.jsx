import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { GameRuntime } from '@play/core';
import { playSkip } from '@play/game-playskip';
import { buildPileFace, faceOf, wildFace } from '../src/games/playskip/faces.js';
import { buildHint, landedCards, outcomeSummary, readBuildPiles, readOpponents, seatsAfter } from '../src/games/playskip/tableModel.js';
import { buildableCardIds, movesBySource, nextSelection, sourcelessMove, targetsFor } from '../src/games/playskip/targeting.js';
import { clearedPiles, isBigMoment, splitAtClears } from '../src/games/playskip/events.js';
import { PlaySkipTable } from '../src/games/playskip/PlaySkipTable.jsx';
import { useEventSegments } from '../src/games/playskip/hooks.js';
import { dragCard } from './dragCard.js';

const DEFINITIONS = { NUMBER_5: { number: 5 }, NUMBER_12: { number: 12 }, WILD: { tags: ['wild'] } };

const play = (cardId, zoneId, buildPile) => ({
    command: { type: 'playCard', playerId: 1, cardId, buildPile },
    source: { zoneId, cardId },
    targets: [{ zoneId: `build:${buildPile}` }],
});
const discard = (cardId, pile) => ({
    command: { type: 'discard', playerId: 1, cardId, discardPile: pile },
    source: { zoneId: 'hand:1', cardId },
    targets: [{ zoneId: `discard:1:${pile}` }],
});
const moved = (cardId, from, to) => ({ type: 'cardMoved', cardId, from, to });

describe('PlaySkip faces', () => {
    it('draws numbers teal and wilds as a star, or the number they were played as', () => {
        expect(faceOf({ id: 1, key: 'NUMBER_5' }, DEFINITIONS)).toMatchObject({ big: '5', corner: '5' });
        expect(faceOf({ id: 2, key: 'WILD', playedAs: null }, DEFINITIONS)).toMatchObject({ big: '★', label: 'Wild' });
        expect(faceOf({ id: 2, key: 'WILD', playedAs: 7 }, DEFINITIONS)).toEqual(wildFace(7));
        expect(wildFace(7)).toMatchObject({ big: '7', corner: '★', ariaLabel: 'Wild, played as 7' });
        expect(faceOf(null, DEFINITIONS)).toBeNull();
    });

    it('gives a build pile top the 1→12 tick bar', () => {
        expect(buildPileFace({ id: 1, key: 'NUMBER_5' }, DEFINITIONS, 5).progress).toEqual({ at: 5, of: 12 });
    });
});

describe('PlaySkip table model', () => {
    it('hints the next number under each build pile', () => {
        expect(buildHint(0)).toBe('empty · next 1');
        expect(buildHint(4)).toBe('next 5');
        expect(buildHint(11)).toBe('next 12 · clears');
    });

    it('reads build pile values from the view', () => {
        const view = { zones: { 'build:2': { count: 1, cards: [{ id: 9, key: 'NUMBER_1' }] } }, buildPiles: [{ buildPile: 2, value: 1, needs: 2 }] };
        const piles = readBuildPiles(view);
        expect(piles.map((pile) => pile.value)).toEqual([0, 1, 0, 0]);
        expect(piles[1]).toMatchObject({ zoneId: 'build:2', needs: 2 });
    });

    it('orders opponents by who plays after the viewer', () => {
        expect(seatsAfter([1, 2, 3, 4], 2)).toEqual([3, 4, 1]);
        expect(seatsAfter([1, 2, 3], 3)).toEqual([1, 2]);
        expect(seatsAfter([1, 2], 9)).toEqual([1, 2]);
        const players = [{ seat: 1, name: 'Mia' }, { seat: 2, name: 'Jo' }, { seat: 3, name: 'Raf' }];
        const view = { players: [1, 2, 3], zones: { 'stock:3': { count: 4, top: { id: 5, key: 'NUMBER_5' } } } };
        const opponents = readOpponents(view, players, 2);
        expect(opponents.map((opponent) => opponent.name)).toEqual(['Raf', 'Mia']);
        expect(opponents[0].stock).toEqual({ zoneId: 'stock:3', count: 4, top: { id: 5, key: 'NUMBER_5' } });
        expect(opponents[0].discards).toHaveLength(4);
    });

    it('holds back cards still flying onto a pile', () => {
        const cards = [{ id: 1 }, { id: 2 }, { id: 3 }];
        expect(landedCards(cards, new Set([3]))).toEqual([{ id: 1 }, { id: 2 }]);
        expect(landedCards(cards, new Set([1]))).toEqual(cards);
    });

    it('sums up a won race, a loss and a stalemate', () => {
        const players = [{ seat: 1, name: 'Mia' }, { seat: 2, name: 'Jo' }];
        expect(outcomeSummary(null, players, 1)).toBeNull();
        expect(outcomeSummary({ winners: [1], scores: { 1: 0, 2: 6 } }, players, 1)).toMatchObject({ title: 'You win!', isWin: true });
        expect(outcomeSummary({ winners: [2], scores: { 1: 3, 2: 0 } }, players, 1)).toMatchObject({ title: 'Jo wins', isWin: false });
        expect(outcomeSummary({ winners: [1, 2], scores: { 1: 2, 2: 2 } }, players, 1)).toMatchObject({
            title: 'Stalemate',
            detail: 'Nobody could play on. Fewest stock cards left: You and Jo.',
        });
    });
});

describe('PlaySkip targeting', () => {
    const moves = [play(11, 'hand:1', 2), play(12, 'stock:1', 1), play(12, 'stock:1', 3), discard(11, 1), discard(11, 2)];

    it('groups moves by the card selected first, and finds each target zone', () => {
        const bySource = movesBySource(moves);
        expect([...bySource.keys()]).toEqual([11, 12]);
        expect([...targetsFor(bySource, 11).keys()]).toEqual(['build:2', 'discard:1:1', 'discard:1:2']);
        expect([...targetsFor(bySource, 12).keys()]).toEqual(['build:1', 'build:3']);
        expect(targetsFor(bySource, null).size).toBe(0);
    });

    it('hints only cards that can go onto a build pile', () => {
        const bySource = movesBySource([play(12, 'stock:1', 1), discard(11, 1)]);
        expect([...buildableCardIds(bySource)]).toEqual([12]);
    });

    it('selects, switches and deselects; cards that are not sources change nothing', () => {
        const bySource = movesBySource(moves);
        expect(nextSelection(null, 11, bySource)).toBe(11);
        expect(nextSelection(11, 12, bySource)).toBe(12);
        expect(nextSelection(12, 12, bySource)).toBeNull();
        expect(nextSelection(11, 99, bySource)).toBe(11);
    });

    it('finds the end turn move, which has no card to select', () => {
        expect(sourcelessMove(moves, 'endTurn')).toBeNull();
        const endTurn = { command: { type: 'endTurn', playerId: 1 }, targets: [] };
        expect(sourcelessMove([...moves, endTurn], 'endTurn')).toBe(endTurn);
    });
});

describe('PlaySkip events', () => {
    it('lets the completing card land before a pile clears', () => {
        const clearing = [];
        for (let id = 1; id <= 12; id += 1) {
            clearing.push(moved(id, 'build:2', 'deck'));
        }
        const events = [moved(12, 'hand:1', 'build:2'), ...clearing, { type: 'buildPileCleared', pileNumber: 2 }, moved(40, 'deck', 'hand:1')];
        const segments = splitAtClears(events);
        expect(segments).toHaveLength(2);
        expect(segments[0]).toEqual([events[0]]);
        expect(segments[1]).toHaveLength(14);
        expect(clearedPiles(segments[1])).toEqual([2]);
        expect(isBigMoment(segments[1])).toBe(true);
        expect(isBigMoment(segments[0])).toBe(false);
    });

    it('keeps a batch without a clearing whole', () => {
        const events = [moved(3, 'hand:1', 'discard:1:2'), { type: 'turnStarted', playerId: 2 }];
        expect(splitAtClears(events)).toEqual([events]);
    });

    const update = (events, commandCount, outcome = null) => ({ matchId: 'm1', events, commandCount, outcome });

    it('plays a new command once, and neither the mount batch nor a redelivered update', () => {
        const mounted = [moved(3, 'hand:1', 'discard:1:2')];
        const { result, rerender } = renderHook(({ match }) => useEventSegments(match), {
            initialProps: { match: update(mounted, 4) },
        });
        expect(result.current).toEqual([]);

        const events = [moved(5, 'hand:2', 'build:1')];
        rerender({ match: update(events, 5) });
        expect(result.current).toEqual(events);

        // The same update arrives again as a fresh array: it is not played a second time.
        const played = result.current;
        rerender({ match: update([...events], 5) });
        expect(result.current).toBe(played);
    });

    it('holds the move that ends the game before telling the shell it has played', () => {
        vi.useFakeTimers();
        try {
            const onPlayedThrough = vi.fn();
            const { rerender } = renderHook(({ match }) => useEventSegments(match, onPlayedThrough), {
                initialProps: { match: update([], 9) },
            });
            rerender({ match: update([moved(5, 'hand:2', 'build:1')], 10, { winners: [2] }) });
            act(() => {
                vi.advanceTimersByTime(1000);
            });
            expect(onPlayedThrough).not.toHaveBeenCalledWith(10);
            act(() => {
                vi.advanceTimersByTime(600);
            });
            expect(onPlayedThrough).toHaveBeenLastCalledWith(10);
        } finally {
            vi.useRealTimers();
        }
    });
});

// --- A whole match through the table ------------------------------------------------------

const PLAYERS = [
    { seat: 1, playerId: 'mia', name: 'Mia', color: '#5b6bff', online: true },
    { seat: 2, playerId: 'jo', name: 'Jo', color: '#2fb58a', online: true },
];

// Legal moves as the server sends them: without the playerId it sets from the sender's seat.
function wireMoves(runtime, seat) {
    return runtime.legalMoves(seat).map((move) => {
        const { playerId, ...command } = move.command;
        return { ...move, command };
    });
}

function matchUpdateFor(runtime, seat, events, commandCount) {
    return {
        matchId: 'm1',
        gameId: 'playskip',
        seat,
        events: playSkip.redactEvents(events, seat),
        view: runtime.view(seat),
        legalActions: runtime.legalActions(seat),
        legalMoves: wireMoves(runtime, seat),
        outcome: runtime.outcome(),
        commandCount,
    };
}

// A card is left out of its pile while it flies there, and jsdom never finishes an animation on
// its own. With animations skipped, waiting a moment lets each move's flights land, so a card
// discarded earlier can be picked up again later.
async function letFlightsLand() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
    });
}

describe('PlaySkip table', () => {
    it.each([
        ['tapping cards and the places they go', selectAndTarget],
        ['dragging cards onto the places they go', dragOntoTarget],
    ])('plays a whole match by %s', async (_, playMove) => {
        const wasSkippingAnimations = MotionGlobalConfig.skipAnimations;
        MotionGlobalConfig.skipAnimations = true;
        onTestFinished(() => {
            MotionGlobalConfig.skipAnimations = wasSkippingAnimations;
        });

        const runtime = GameRuntime.create(playSkip, { players: [1, 2], options: { stockSize: 3 }, seed: 'ui-test' });
        const sent = [];
        const sendCommand = async (command) => {
            sent.push(command);
        };
        const tableFor = (seat, events, commandCount) => (
            <PlaySkipTable match={matchUpdateFor(runtime, seat, events, commandCount)} players={PLAYERS.map((player) => ({ ...player, isMe: player.seat === seat }))} me={PLAYERS[seat - 1].playerId} sendCommand={sendCommand} readOnly={false} />
        );

        let seat = runtime.view(1).turn.playerId;
        const { container, rerender } = render(tableFor(seat, [], 0));
        let commands = 0;
        const typesPlayed = new Set();
        while (!runtime.outcome() && commands < 400) {
            const moves = wireMoves(runtime, seat);
            // Prefer building (the race moves on), then end the turn, then discard.
            const move = moves.find((candidate) => candidate.command.type === 'playCard')
                ?? moves.find((candidate) => candidate.command.type === 'endTurn')
                ?? moves[0];

            sent.length = 0;
            // Each fireEvent is its own act, so the selection redraws between the two taps.
            await playMove(container, move, runtime.view(seat));
            await act(async () => {});
            expect(sent).toEqual([move.command]);

            const result = runtime.dispatch({ ...move.command, playerId: seat });
            expect(result.ok).toBe(true);
            commands += 1;
            typesPlayed.add(move.command.type);
            seat = runtime.view(1).turn.playerId;
            rerender(tableFor(seat, result.events, commands));
            await letFlightsLand();
        }

        expect(runtime.outcome()).not.toBeNull();
        expect([...typesPlayed]).toEqual(expect.arrayContaining(['discard', 'playCard']));
        expect(container.querySelector('.pc-outcome')).not.toBeNull();
    });
});

/** Taps the move's card, then the place it goes (or End turn), the way a player would. */
function selectAndTarget(container, move, view) {
    if (move.source) {
        fireEvent.click(sourceButton(container, move.source, view));
    }
    if (move.targets.length > 0) {
        const target = container.querySelector(`[data-zone-id="${move.targets[0].zoneId}"]`);
        const button = target.matches('button') ? target : target.querySelector('button[data-targetable]');
        fireEvent.click(button);
        return;
    }
    fireEvent.click(container.querySelector('button.btn-primary'));
}

/** Drags the move's card onto the place it goes (End turn has no card, so it is tapped). */
async function dragOntoTarget(container, move, view) {
    if (!move.source) {
        selectAndTarget(container, move, view);
        return;
    }
    const findTarget = () => container.querySelector(`[data-drop-key="${move.targets[0].zoneId}"]`);
    await dragCard(sourceButton(container, move.source, view), findTarget);
}

// The ui-kit Hand draws its cards in the view's order without ids, so a hand card is found by
// its position; the table's own piles mark their cards with data-card-id.
function sourceButton(container, source, view) {
    const zone = container.querySelector(`[data-zone-id="${source.zoneId}"]`);
    let button;
    if (source.zoneId.startsWith('hand:')) {
        const index = view.zones[source.zoneId].cards.findIndex((card) => card.id === source.cardId);
        button = zone.querySelectorAll('button.pk-card')[index];
    } else {
        button = zone.querySelector(`button[data-card-id="${source.cardId}"]`);
    }
    if (!button) {
        throw new Error(`No selectable card ${source.cardId} in ${source.zoneId}`);
    }
    return button;
}
