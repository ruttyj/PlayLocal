import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { toast } from 'sonner';
import { GameRuntime } from '@play/core';
import { playSkip } from '@play/game-playskip';
import { Pile, SHELL_CUES, ZoneTransitionProvider, cueFor, paper, playFeedbackSound } from '@play/ui-kit';
import { gamePluginFor } from '../src/games/registry.js';
import { buildPileFace, cardWord, faceOf, numberFace, shortLabel, specialFace, tileLabel } from '../src/games/playskip/faces.js';
import { buildHint, cascadeOf, countsFrom, landedCards, landedValue, outcomeSummary, previewPlay, readBuildPiles, readOpponents, readOwnBoard, seatsAfter, undoWaitingLine } from '../src/games/playskip/tableModel.js';
import { buildableCardIds, movesBySource, nextSelection, sameMove, sourcelessMove, targetsFor, targetsIn } from '../src/games/playskip/targeting.js';
import { movesToOffer, withPlays } from '../src/games/playskip/onTheirWay.js';
import { clearedPiles, isBigMoment, splitAtClears } from '../src/games/playskip/events.js';
import { PlaySkipTable } from '../src/games/playskip/PlaySkipTable.jsx';
import {
    useCallouts,
    useClearBursts,
    useEventSegments,
    useFlights,
    useHasMoved,
    useLowStock,
    useStreak,
    useTurnNudge,
    useTurnStartCount,
    useTurnTitle,
} from '../src/games/playskip/hooks.js';
import { CALLOUT, withCallout, withoutKind } from '../src/games/playskip/callouts.js';
import { lowStockAlerts, stackDepths, stockHeat } from '../src/games/playskip/stockPile.js';
import { NO_STOCK_RUN, isMilestone, isStreak, milestoneMoment, stockRunAfter, undoMoment } from '../src/games/playskip/moments.js';
import { OpponentStrip } from '../src/games/playskip/Opponents.jsx';
import { StreakBadge } from '../src/games/playskip/StreakBadge.jsx';
import { wideLayout } from '../src/games/playskip/wideLayout.js';
import { dragCard } from './dragCard.js';

vi.mock('@play/ui-kit', async (importOriginal) => ({ ...(await importOriginal()), playFeedbackSound: vi.fn() }));

const DEFINITIONS = {
    NUMBER_5: { number: 5 },
    NUMBER_12: { number: 12 },
    PLUS_1: { tags: ['special'], operation: 'PLUS', amount: 1 },
    PLUS_2: { tags: ['special'], operation: 'PLUS', amount: 2 },
    MINUS_1: { tags: ['special'], operation: 'MINUS', amount: 1 },
    MINUS_12: { tags: ['special'], operation: 'MINUS', amount: 12 },
    TIMES_3: { tags: ['special'], operation: 'TIMES', amount: 3 },
    DIVIDE_2: { tags: ['special'], operation: 'DIVIDE', amount: 2 },
    PLUS_OR_MINUS_2: { tags: ['special'], operation: 'PLUS_OR_MINUS', amount: 2 },
    TIMES_OR_DIVIDE_2: { tags: ['special'], operation: 'TIMES_OR_DIVIDE', amount: 2 },
};

// operation: how a ± or ×÷ is played. The command for any other card has none.
const play = (cardId, zoneId, buildPile, operation) => ({
    command: { type: 'playCard', playerId: 1, cardId, buildPile, ...(operation && { operation }) },
    source: { zoneId, cardId },
    targets: [{ zoneId: `build:${buildPile}` }],
});
const discard = (cardId, pile) => ({
    command: { type: 'discard', playerId: 1, cardId, discardPile: pile },
    source: { zoneId: 'hand:1', cardId },
    targets: [{ zoneId: `discard:1:${pile}` }],
});
const moved = (cardId, from, to) => ({ type: 'cardMoved', cardId, from, to });

/** The WCAG relative luminance of '#rrggbb'. */
function luminance(hex) {
    const [red, green, blue] = [1, 3, 5].map((start) => {
        const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** The WCAG contrast ratio of a colour on a lighter background. */
function contrast(color, background) {
    return (luminance(background) + 0.05) / (luminance(color) + 0.05);
}

describe('PlaySkip faces', () => {
    it('draws numbers, and no face for a card this viewer can\'t see', () => {
        expect(faceOf({ id: 1, key: 'NUMBER_5' }, DEFINITIONS)).toMatchObject({ big: '5', corner: '5' });
        expect(faceOf(null, DEFINITIONS)).toBeNull();
    });

    it('draws special cards as their operation and amount, or the number they took the pile to', () => {
        expect(faceOf({ id: 1, key: 'PLUS_1', playedAs: null }, DEFINITIONS)).toMatchObject({ big: '+1', corner: '+1', label: 'Any pile', ariaLabel: '+1' });
        expect(faceOf({ id: 1, key: 'PLUS_1', playedAs: 7 }, DEFINITIONS)).toMatchObject({ big: '7', corner: '+1', ariaLabel: '+1, played as 7' });
        expect(faceOf({ id: 1, key: 'PLUS_2', playedAs: null }, DEFINITIONS)).toMatchObject({ big: '+2', label: 'Any pile', ariaLabel: '+2' });
        expect(faceOf({ id: 2, key: 'MINUS_1', playedAs: 11 }, DEFINITIONS)).toMatchObject({ big: '11', corner: '−1', ariaLabel: '−1, played as 11' });
        expect(faceOf({ id: 3, key: 'TIMES_3', playedAs: null }, DEFINITIONS)).toMatchObject({ big: '×3', corner: '×3', label: 'Not on 0' });
        expect(faceOf({ id: 4, key: 'DIVIDE_2', playedAs: 5 }, DEFINITIONS)).toMatchObject({ big: '5', corner: '÷2', ariaLabel: '÷2, played as 5' });
        expect(faceOf({ id: 5, key: 'PLUS_OR_MINUS_2', playedAs: null }, DEFINITIONS)).toMatchObject({ big: '±2', corner: '±2', label: 'Any pile', ariaLabel: '±2' });
        expect(faceOf({ id: 5, key: 'PLUS_OR_MINUS_2', playedAs: 3 }, DEFINITIONS)).toMatchObject({ big: '3', corner: '±2', ariaLabel: '±2, played as 3' });
        expect(shortLabel({ id: 2, key: 'MINUS_1', playedAs: null }, DEFINITIONS)).toBe('−1');
        expect(shortLabel({ id: 3, key: 'TIMES_3', playedAs: null }, DEFINITIONS)).toBe('×3');
    });

    it('draws a sign for ×÷ on its card and tiles, and says it in words', () => {
        const card = { id: 6, key: 'TIMES_OR_DIVIDE_2', playedAs: null };
        const inHand = faceOf(card, DEFINITIONS);
        expect(inHand).toMatchObject({ label: 'Not on 0', ariaLabel: 'times or divide 2' });
        const onPile = faceOf({ ...card, playedAs: 3 }, DEFINITIONS);
        expect(onPile).toMatchObject({ big: '3', ariaLabel: 'times or divide 2, played as 3' });
        for (const drawn of [inHand.big, inHand.corner, onPile.corner, tileLabel(card, DEFINITIONS)]) {
            const { container } = render(drawn);
            expect(container.querySelector('svg')).not.toBeNull();
            expect(container).toHaveTextContent(/^2$/);
        }
        expect(cardWord(card, DEFINITIONS)).toBe('×÷2');
        expect(tileLabel({ id: 5, key: 'PLUS_OR_MINUS_2' }, DEFINITIONS)).toBe('±2');
    });

    it('names a card in a sentence, even one this viewer never saw', () => {
        expect(cardWord({ id: 1, key: 'NUMBER_5' }, DEFINITIONS)).toBe('5');
        expect(cardWord({ id: 2, key: 'PLUS_1', playedAs: 7 }, DEFINITIONS)).toBe('+1');
        expect(cardWord({ id: 3, key: 'MINUS_1', playedAs: 11 }, DEFINITIONS)).toBe('−1');
        expect(cardWord(undefined, DEFINITIONS)).toBe('card');
    });

    it('tells special cards that move a pile on from those that take it back by colour, and a ± or ×÷ from both', () => {
        const toneOf = (key) => faceOf({ id: 1, key }, DEFINITIONS).tone;
        expect(toneOf('PLUS_1')).toBe(toneOf('PLUS_2'));
        expect(toneOf('TIMES_3')).toBe(toneOf('PLUS_2'));
        expect(toneOf('DIVIDE_2')).toBe(toneOf('MINUS_1'));
        expect(toneOf('PLUS_2')).not.toBe(toneOf('MINUS_1'));
        expect([toneOf('PLUS_2'), toneOf('MINUS_1')]).not.toContain(toneOf('PLUS_OR_MINUS_2'));
        expect(toneOf('TIMES_OR_DIVIDE_2')).toBe(toneOf('PLUS_OR_MINUS_2'));
    });

    it('gives every number a colour of its own, readable on the card, that no special card has', () => {
        const tones = [];
        for (let number = 1; number <= 12; number += 1) {
            tones.push(numberFace(number).tone);
        }
        tones.push(specialFace(DEFINITIONS.PLUS_2).tone, specialFace(DEFINITIONS.MINUS_1).tone, specialFace(DEFINITIONS.PLUS_OR_MINUS_2).tone);
        expect(new Set(tones).size).toBe(15);
        for (const tone of tones) {
            expect(contrast(tone, paper.face)).toBeGreaterThan(3.5);
        }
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
        expect(buildHint(12)).toBe('12 · clears');
    });

    it('says what the selected card would do to a pile, round past 12', () => {
        const textOn = (value, key) => previewPlay({ value }, { id: 1, key }, DEFINITIONS).text;
        expect(textOn(4, 'PLUS_1')).toBe('+1 makes it 5');
        expect(textOn(11, 'PLUS_1')).toBe('+1 makes 12 · clears');
        expect(textOn(4, 'NUMBER_5')).toBe('next 5');
        expect(textOn(11, 'NUMBER_12')).toBe('next 12 · clears');
        expect(textOn(11, 'PLUS_2')).toBe('+2 makes it 1 · clears');
        expect(textOn(10, 'PLUS_2')).toBe('+2 makes 12 · clears');
        expect(textOn(0, 'MINUS_1')).toBe('−1 makes it 11');
        expect(textOn(1, 'MINUS_1')).toBe('−1 empties it');
        expect(textOn(8, 'TIMES_3')).toBe('×3 makes 12 · clears');
        expect(textOn(7, 'TIMES_3')).toBe('×3 makes it 9 · clears');
        expect(textOn(2, 'TIMES_3')).toBe('×3 makes it 6');
        expect(textOn(1, 'DIVIDE_2')).toBe('÷2 empties it');
        expect(textOn(0, 'MINUS_12')).toBe('−12 leaves it empty');
    });

    it('says what each way to play a ± would do to a pile', () => {
        const textOn = (value, operation) => previewPlay({ value }, { id: 1, key: 'PLUS_OR_MINUS_2' }, DEFINITIONS, operation).text;
        expect(textOn(7, 'MINUS')).toBe('−2 makes it 5');
        expect(textOn(7, 'PLUS')).toBe('+2 makes it 9');
        expect(textOn(2, 'MINUS')).toBe('−2 empties it');
        expect(textOn(0, 'MINUS')).toBe('−2 makes it 10');
        expect(textOn(10, 'PLUS')).toBe('+2 makes 12 · clears');
        expect(textOn(11, 'PLUS')).toBe('+2 makes it 1 · clears');
    });

    it('shows the number of the last card that landed while others fly', () => {
        const cards = [{ id: 1, key: 'MINUS_1', playedAs: 11 }, { id: 2, key: 'MINUS_1', playedAs: 10 }];
        const pile = { value: 10, cards };
        expect(landedValue(pile, cards, DEFINITIONS)).toBe(10);
        expect(landedValue(pile, cards.slice(0, 1), DEFINITIONS)).toBe(11);
        expect(landedValue(pile, [], DEFINITIONS)).toBe(0);
        expect(landedValue({ value: 7, cards: [{ id: 3, key: 'NUMBER_5' }, cards[0]] }, [{ id: 3, key: 'NUMBER_5' }], DEFINITIONS)).toBe(5);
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
        const view = {
            players: [1, 2, 3],
            zones: {
                'stock:3': { count: 4, top: { id: 5, key: 'NUMBER_5' } },
                'discard:3:1': { count: 0, cards: [] },
                'discard:3:2': { count: 1, cards: [{ id: 6, key: 'NUMBER_12' }] },
            },
        };
        const opponents = readOpponents(view, players, 2);
        expect(opponents.map((opponent) => opponent.name)).toEqual(['Raf', 'Mia']);
        expect(opponents[0].stock).toEqual({ zoneId: 'stock:3', count: 4, top: { id: 5, key: 'NUMBER_5' } });
        expect(opponents[0].discards.map((pile) => [pile.zoneId, pile.count])).toEqual([['discard:3:1', 0], ['discard:3:2', 1]]);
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

    it('keeps the two ways to play a ± on a pile apart', () => {
        const [minus, plus, elsewhere] = [play(13, 'hand:1', 2, 'MINUS'), play(13, 'hand:1', 2, 'PLUS'), discard(13, 1)];
        const targets = targetsFor(movesBySource([minus, plus, elsewhere]), 13);
        expect([...targets]).toEqual([['build:2:MINUS', minus], ['build:2:PLUS', plus], ['discard:1:1', elsewhere]]);
        expect(targetsIn(targets, 'build:2')).toEqual([{ place: 'build:2:MINUS', move: minus }, { place: 'build:2:PLUS', move: plus }]);
        expect(targetsIn(targets, 'discard:1:1')).toEqual([{ place: 'discard:1:1', move: elsewhere }]);
        expect(targetsIn(targets, 'build:1')).toEqual([]);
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

    it('lets a Swap land on the Action pile before it goes back to the deck', () => {
        const played = { type: 'cardMoved', cardId: 5, from: 'hand:2', to: 'action' };
        const returned = { type: 'cardMoved', cardId: 5, from: 'action', to: 'deck' };
        expect(splitAtClears([played, returned])).toEqual([[played], [returned]]);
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

    it('plays an undo at once after a run of answers, which move no cards', () => {
        vi.useFakeTimers();
        onTestFinished(() => vi.useRealTimers());
        const { result, rerender } = renderHook(({ match }) => useEventSegments(match), { initialProps: { match: update([], 3) } });
        for (const commandCount of [4, 5, 6]) {
            rerender({ match: update([{ type: 'undoAnswered', playerId: commandCount, approve: true }], commandCount) });
        }
        const undone = [moved(5, 'build:1', 'hand:2'), { type: 'playUndone', playerId: 2, cardId: 5, buildPile: 1 }];
        rerender({ match: update(undone, 7) });

        // A step ends on a timer and the next one starts on the redraw after it.
        for (let step = 0; step < 10; step += 1) {
            act(() => vi.advanceTimersByTime(1));
        }
        expect(result.current).toEqual(undone);
    });

    it("leaves out the viewer's own card, and clears the pile it completes once it is there", () => {
        vi.useFakeTimers();
        onTestFinished(() => vi.useRealTimers());
        const clearing = [moved(12, 'build:1', 'deck'), { type: 'buildPileCleared', pileNumber: 1 }];
        const segmentAfter = (ownPlay) => {
            const { result, rerender } = renderHook(({ match }) => useEventSegments(match, undefined, [ownPlay]), { initialProps: { match: update([], 3) } });
            rerender({ match: update([moved(12, 'hand:1', 'build:1'), ...clearing], 4) });
            return result;
        };
        const dropped = play(12, 'hand:1', 1);
        expect(segmentAfter(dropped).current).toEqual(clearing);

        const tapped = segmentAfter({ ...dropped, landsAt: Date.now() + 300 });
        act(() => vi.advanceTimersByTime(299));
        expect(tapped.current).toEqual([]);
        act(() => vi.advanceTimersByTime(1));
        expect(tapped.current).toEqual(clearing);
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

describe('PlaySkip desktop layout', () => {
    it('keeps the phone layout in small windows', () => {
        expect(wideLayout({ width: 390, height: 844, opponentCount: 1, discardPiles: 4 })).toBeNull();
        expect(wideLayout({ width: 1280, height: 500, opponentCount: 1, discardPiles: 4 })).toBeNull();
    });

    it('grows the cards with the window, held back by its shorter side', () => {
        const laptop = wideLayout({ width: 1280, height: 720, opponentCount: 1, discardPiles: 4 });
        const monitor = wideLayout({ width: 1920, height: 1080, opponentCount: 1, discardPiles: 4 });
        const tallAndNarrow = wideLayout({ width: 1000, height: 1400, opponentCount: 1, discardPiles: 4 });
        expect(monitor.build).toBeGreaterThan(laptop.build);
        expect(monitor.hand).toBeLessThan(monitor.build);
        expect(tallAndNarrow.build).toBeLessThan(monitor.build);
        expect(monitor.isStacked).toBe(false);
        expect(tallAndNarrow.isStacked).toBe(true);
    });

    it('shrinks the opponents to fit five side by side', () => {
        const one = wideLayout({ width: 1280, height: 720, opponentCount: 1, discardPiles: 4 });
        const five = wideLayout({ width: 1280, height: 720, opponentCount: 5, discardPiles: 4 });
        expect(five.build).toBe(one.build);
        expect(five.opponent).toBeLessThan(one.opponent);
    });

    it('shrinks the cards to fit more discard piles, yours beside your hand and every opponent\'s', () => {
        const four = wideLayout({ width: 1000, height: 900, opponentCount: 3, discardPiles: 4 });
        const six = wideLayout({ width: 1000, height: 900, opponentCount: 3, discardPiles: 6 });
        expect(six.isStacked).toBe(false);
        // Two more piles are a build pile's width more, in a row of six and a half.
        expect(six.build).toBeLessThan(four.build * 0.9);
        expect(six.opponent).toBeLessThan(four.opponent);
    });
});

describe('PlaySkip discard piles', () => {
    const CARDS = [
        { id: 1, key: 'NUMBER_12' },
        { id: 2, key: 'NUMBER_12' },
        { id: 3, key: 'NUMBER_5' },
        { id: 4, key: 'PLUS_1', playedAs: null },
        { id: 5, key: 'NUMBER_12' },
    ];

    function opponentWith(seat, cards) {
        const discards = [1, 2, 3, 4].map((pileNumber) => ({ pileNumber, zoneId: `discard:${seat}:${pileNumber}`, cards: pileNumber === 1 ? cards : [] }));
        return { seat, name: `P${seat}`, online: true, handCount: 5, stock: { zoneId: `stock:${seat}`, count: 0, top: null }, discards };
    }

    function renderStrip(opponents, { inFlight = new Set(), hasManyPiles = false, wideCardWidth = null } = {}) {
        return render(
            <ZoneTransitionProvider>
                <OpponentStrip opponents={opponents} turnSeat={1} definitions={DEFINITIONS} inFlight={inFlight} run={NO_STOCK_RUN} hasManyPiles={hasManyPiles} wideCardWidth={wideCardWidth} />
            </ZoneTransitionProvider>,
        );
    }

    it('cascades the top three cards and says how many are under them', () => {
        expect(cascadeOf([])).toEqual({ shown: [], notShown: 0 });
        expect(cascadeOf(CARDS.slice(0, 3))).toEqual({ shown: CARDS.slice(0, 3), notShown: 0 });
        expect(cascadeOf(CARDS)).toEqual({ shown: CARDS.slice(2), notShown: 2 });
    });

    it("shows a lone opponent's cards cascaded, the top one last", () => {
        const { getByLabelText } = renderStrip([opponentWith(2, CARDS)]);
        const pile = getByLabelText('Discard 1: 12, on +1, 5 and 2 more');
        const faces = [...pile.querySelectorAll('.pk-card__big')].map((face) => face.textContent);
        expect(faces).toEqual(['5', '+1', '12']);
        expect(pile.querySelector('.pc-discard__count').textContent).toBe('5');
        expect(getByLabelText('Discard 2: empty')).toBeTruthy();
    });

    it('cascades the small tiles of several opponents too', () => {
        const { getByLabelText } = renderStrip([opponentWith(2, CARDS), opponentWith(3, [])]);
        const pile = getByLabelText('Discard 1: 12, on +1, 5 and 2 more');
        const tiles = [...pile.querySelectorAll('.pc-mini')];
        expect(tiles.map((tile) => tile.textContent)).toEqual(['5', '+1', '12']);
        expect(tiles.map((tile) => tile.hasAttribute('data-buried'))).toEqual([true, true, false]);
    });

    it('gives two opponents a row for their piles on a phone held sideways, where one row is too narrow', () => {
        const isDense = () => {
            const { container } = renderStrip([opponentWith(2, CARDS), opponentWith(3, [])]);
            return container.querySelector('.pc-opponents').hasAttribute('data-dense');
        };
        expect(isDense()).toBe(false);

        vi.stubGlobal('matchMedia', (query) => ({ matches: query.includes('landscape'), addEventListener: () => {}, removeEventListener: () => {} }));
        onTestFinished(() => {
            vi.unstubAllGlobals();
        });
        expect(isDense()).toBe(true);
    });

    it('shows a special card in an opponent\'s pile by its corner, without the words it would cover', () => {
        const { getByLabelText } = renderStrip([opponentWith(2, [{ id: 6, key: 'TIMES_3', playedAs: null }])]);
        expect(getByLabelText('Discard 1: ×3').textContent).toBe('×3×3×3');
    });

    it('leaves out a card that is still flying there', () => {
        const { getByLabelText } = renderStrip([opponentWith(2, CARDS.slice(0, 3))], { inFlight: new Set([3]) });
        expect(getByLabelText('Discard 1: 12, on 12')).toBeTruthy();
    });

    it('turns cards into tiles on the desktop only when more piles than usual leave them too narrow', () => {
        const hasTiles = (layout) => {
            const { container } = renderStrip([opponentWith(2, CARDS), opponentWith(3, [])], layout);
            return container.querySelector('.pc-mini') !== null;
        };
        expect(hasTiles({ hasManyPiles: true, wideCardWidth: 25 })).toBe(true);
        expect(hasTiles({ hasManyPiles: true, wideCardWidth: 26 })).toBe(false);
        expect(hasTiles({ hasManyPiles: false, wideCardWidth: 20 })).toBe(false);
    });
});

describe('PlaySkip stock piles', () => {
    it('gets thinner with every card played, down to a single card', () => {
        expect(stackDepths(1)).toEqual([]);
        for (let count = 2; count <= 30; count += 1) {
            const deepest = stackDepths(count).at(-1);
            expect(deepest).toBeGreaterThan(stackDepths(count - 1).at(-1) ?? 0);
            expect(deepest).toBeLessThanOrEqual(1);
        }
    });

    it('heats up over the last three cards', () => {
        expect([0, 1, 2, 3, 4, 30].map(stockHeat)).toEqual([0, 3, 2, 1, 0, 0]);
    });

    it('keeps the number readable (WCAG AA) at every heat', () => {
        const css = fs.readFileSync(path.join(import.meta.dirname, '../src/games/playskip/playskip.css'), 'utf8');
        const [, numberColor] = css.match(/\n\.pc-count \{[^}]*\n {4}color: (#[0-9a-f]{6});/);
        const heats = [...css.matchAll(/\[data-heat='\d'\] \{ --heat: (#[0-9a-f]{6});/g)].map(([, heat]) => heat);
        expect(heats).toHaveLength(3);
        for (const heat of heats) {
            expect(contrast(numberColor, heat)).toBeGreaterThanOrEqual(4.5);
        }
        // Nothing gives a hot stock's number a colour of its own.
        expect(css).not.toMatch(/\.pc-stock\[data-heat[^{]*\.pc-count \{[^}]*[^-]color:/);
    });

    it('alerts when a stock runs low and at its last card, and at nothing else', () => {
        const alertsFor = (before, after) => lowStockAlerts({ 1: before }, { 1: after });
        expect(alertsFor(4, 3)).toEqual([{ seat: 1, count: 3 }]);
        expect(alertsFor(3, 2)).toEqual([]);
        expect(alertsFor(2, 1)).toEqual([{ seat: 1, count: 1 }]);
        expect(alertsFor(1, 0)).toEqual([]);
        expect(lowStockAlerts({}, { 1: 3 })).toEqual([]);
    });

    it('stays quiet for a small starting stock, a repeated update and a finished match', () => {
        const onLow = vi.fn();
        const update = (mine, theirs, outcome = null) => ({
            outcome,
            view: { players: [1, 2], zones: { 'stock:1': { count: mine }, 'stock:2': { count: theirs } } },
        });
        const { rerender } = renderHook(({ match }) => useLowStock(match, 1, onLow), { initialProps: { match: update(3, 4) } });
        expect(onLow).not.toHaveBeenCalled();
        rerender({ match: update(3, 3) });
        rerender({ match: update(3, 3) });
        expect(onLow.mock.calls).toEqual([[{ seat: 2, count: 3 }]]);
        rerender({ match: update(1, 3, { winners: [2] }) });
        expect(onLow).toHaveBeenCalledTimes(1);
    });
});

describe('PlaySkip callouts', () => {
    const callout = (kind, name = kind) => ({ kind, moment: { key: name }, holdMs: 1000 });
    const names = (queue) => queue.map((entry) => entry.moment.key);

    it('lets the showing one finish, then goes by priority', () => {
        let queue = [];
        for (const kind of [CALLOUT.STREAK, CALLOUT.UNDO, CALLOUT.STREAK, CALLOUT.LOW_STOCK, CALLOUT.TURN]) {
            queue = withCallout(queue, callout(kind));
        }
        expect(names(queue)).toEqual(['streak', 'turn', 'lowStock', 'streak', 'undo']);
        expect(names(withoutKind(queue, CALLOUT.TURN))).toEqual(['streak', 'lowStock', 'streak', 'undo']);
        expect(withoutKind([], CALLOUT.TURN)).toEqual([]);
    });

    it('shows them one at a time with a gap, losing none', () => {
        vi.useFakeTimers();
        onTestFinished(() => vi.useRealTimers());
        const { result } = renderHook(() => useCallouts());
        act(() => {
            result.current.add(callout(CALLOUT.LOW_STOCK));
            result.current.add(callout(CALLOUT.STREAK));
        });
        expect(result.current.moment.key).toBe('lowStock');
        act(() => vi.advanceTimersByTime(1000));
        expect(result.current.moment).toBeNull();
        act(() => vi.advanceTimersByTime(300));
        expect(result.current.moment.key).toBe('streak');
        act(() => vi.advanceTimersByTime(1300));
        expect(result.current.moment).toBeNull();
    });
});

describe('PlaySkip turn alerts', () => {
    it('nudges after 20 seconds, then every 40, until the player does something', () => {
        vi.useFakeTimers();
        onTestFinished(() => vi.useRealTimers());
        const onNudge = vi.fn();
        const { rerender } = renderHook(({ isWaiting, activity }) => useTurnNudge(isWaiting, activity, onNudge), {
            initialProps: { isWaiting: true, activity: 'a' },
        });
        vi.advanceTimersByTime(19_900);
        expect(onNudge).toHaveBeenCalledTimes(0);
        vi.advanceTimersByTime(200);
        expect(onNudge).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(40_000);
        expect(onNudge).toHaveBeenCalledTimes(2);

        rerender({ isWaiting: true, activity: 'b' });
        vi.advanceTimersByTime(19_900);
        expect(onNudge).toHaveBeenCalledTimes(2);
        rerender({ isWaiting: false, activity: 'b' });
        vi.advanceTimersByTime(60_000);
        expect(onNudge).toHaveBeenCalledTimes(2);
    });

    it('knows when the player has made their first move of the turn', () => {
        const { result, rerender } = renderHook(({ isMyTurn, count }) => useHasMoved(isMyTurn, count), { initialProps: { isMyTurn: false, count: 4 } });
        rerender({ isMyTurn: true, count: 5 });
        expect(result.current).toBe(false);
        rerender({ isMyTurn: true, count: 6 });
        expect(result.current).toBe(true);
        rerender({ isMyTurn: false, count: 7 });
        rerender({ isMyTurn: true, count: 8 });
        expect(result.current).toBe(false);
    });

    it('says so in the tab title, and puts the title back', () => {
        document.title = 'Play';
        const { rerender, unmount } = renderHook(({ isMyTurn }) => useTurnTitle(isMyTurn), { initialProps: { isMyTurn: true } });
        expect(document.title).toBe('Your turn!');
        rerender({ isMyTurn: false });
        expect(document.title).toBe('Play');
        rerender({ isMyTurn: true });
        unmount();
        expect(document.title).toBe('Play');
    });
});

describe('PlaySkip moments', () => {
    const stockPlay = (seat) => moved(7, `stock:${seat}`, 'build:1');

    it('counts the stock cards one player plays in a turn', () => {
        const one = stockRunAfter(NO_STOCK_RUN, [stockPlay(1)]);
        expect(isStreak(one)).toBe(false);
        // Hand cards in between neither add to the run nor end it.
        const two = stockRunAfter(one, [moved(8, 'hand:1', 'build:2'), stockPlay(1)]);
        expect(two).toEqual({ seat: 1, count: 2 });
        expect(isStreak(two)).toBe(true);
        expect(stockRunAfter(two, [{ type: 'turnStarted', playerId: 2 }])).toEqual(NO_STOCK_RUN);
    });

    it('calls out every fifth card, naming the player', () => {
        const milestones = [1, 2, 3, 4, 5, 6, 9, 10, 15].filter((count) => isMilestone({ seat: 1, count }));
        expect(milestones).toEqual([5, 10, 15]);
        expect(isMilestone(NO_STOCK_RUN)).toBe(false);

        const players = [{ seat: 2, name: 'Jo' }];
        expect(milestoneMoment({ seat: 1, count: 5 }, players, 1)).toMatchObject({ title: "You're on fire!", detail: 'You · 5 stock cards this turn' });
        expect(milestoneMoment({ seat: 2, count: 5 }, players, 1)).toMatchObject({ title: 'On fire!', detail: 'Jo · 5 stock cards this turn' });
        expect(milestoneMoment({ seat: 2, count: 10 }, players, 1)).toMatchObject({ title: 'Unstoppable!' });
    });

    it('counts a streak until the turn ends, and reports a milestone once', () => {
        const onMilestone = vi.fn();
        const update = (commandCount, events) => ({ commandCount, events, outcome: null });
        const { result, rerender } = renderHook(({ match }) => useStreak(match, 1, onMilestone), { initialProps: { match: update(0, []) } });

        for (let count = 1; count <= 4; count += 1) {
            rerender({ match: update(count, [stockPlay(2)]) });
            expect(result.current).toEqual({ seat: 2, count });
        }
        expect(onMilestone).not.toHaveBeenCalled();
        rerender({ match: update(5, [stockPlay(2)]) });
        rerender({ match: update(5, [stockPlay(2)]) });
        expect(onMilestone.mock.calls).toEqual([[{ seat: 2, count: 5 }]]);

        rerender({ match: update(6, [{ type: 'turnStarted', playerId: 1 }]) });
        expect(result.current).toEqual(NO_STOCK_RUN);
    });

    it('starts counting afresh after missed updates', () => {
        const update = (commandCount) => ({ commandCount, events: [stockPlay(2)], outcome: null });
        const { result, rerender } = renderHook(({ match }) => useStreak(match, 1, () => {}), { initialProps: { match: update(0) } });
        rerender({ match: update(1) });
        rerender({ match: update(2) });
        expect(result.current.count).toBe(2);
        rerender({ match: update(5) });
        expect(result.current.count).toBe(1);
    });

    it('shows the counter only on the pile of the player on the streak', () => {
        const { container, rerender } = render(<StreakBadge run={{ seat: 2, count: 3 }} seat={2} />);
        expect(container.textContent).toBe('×3');
        rerender(<StreakBadge run={{ seat: 2, count: 3 }} seat={1} />);
        expect(container.textContent).toBe('');
        rerender(<StreakBadge run={{ seat: 2, count: 1 }} seat={2} />);
        expect(container.textContent).toBe('');
    });

    it('removes a clear burst even though its segment ends first', () => {
        vi.useFakeTimers();
        onTestFinished(() => vi.useRealTimers());
        const { result, rerender } = renderHook(({ events }) => useClearBursts(events), {
            initialProps: { events: [{ type: 'buildPileCleared', pileNumber: 2 }] },
        });
        expect([...result.current.keys()]).toEqual([2]);
        rerender({ events: [] });
        act(() => {
            vi.advanceTimersByTime(1400);
        });
        expect(result.current.size).toBe(0);
    });

    it('counts turn starts, and the first turn only when the match is new', () => {
        const { result, rerender } = renderHook(({ isMyTurn }) => useTurnStartCount(isMyTurn, false), { initialProps: { isMyTurn: true } });
        expect(result.current).toBe(0);
        rerender({ isMyTurn: false });
        rerender({ isMyTurn: true });
        expect(result.current).toBe(1);
        expect(renderHook(() => useTurnStartCount(true, true)).result.current).toBe(1);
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

// --- What a play would make of each pile --------------------------------------------------

const NO_EVENTS = { emit() {} };

/** Puts a card with this key from the deck on top of the zone, past the rules. */
function moveFromDeck(runtime, key, zoneId) {
    const { cards, zones } = runtime.getStateForTests();
    const cardId = zones.cardsIn('deck').find((candidate) => cards.get(candidate).key === key);
    zones.move(cardId, zoneId, NO_EVENTS);
}

/**
 * A match on seat 1's turn, holding `hand` (card keys) with the build piles built up to
 * `piles`, such as { hand: ['PLUS_2'], piles: [10, 11, 0, 3] }. `stockTop` (a card key) goes on
 * top of seat 1's stock, and `options` are more of the match's options.
 */
function matchWith({ hand, piles, stockTop, options, players = [1, 2] }) {
    const deck = { ...playSkip.defaultOptions.deck, TIMES_2: 2, DIVIDE_2: 2, PLUS_OR_MINUS_2: 2, PLUS_OR_MINUS_6: 2, PLUS_OR_MINUS_12: 2 };
    const runtime = GameRuntime.create(playSkip, { players, options: { stepCards: true, deck, ...options }, seed: 'preview' });
    const { zones } = runtime.getStateForTests();
    for (const cardId of zones.cardsIn('hand:1')) {
        zones.move(cardId, 'deck', NO_EVENTS);
    }
    hand.forEach((key) => moveFromDeck(runtime, key, 'hand:1'));
    if (stockTop) {
        moveFromDeck(runtime, stockTop, 'stock:1');
    }
    piles.forEach((value, index) => {
        for (let number = 1; number <= value; number += 1) {
            moveFromDeck(runtime, `NUMBER_${number}`, `build:${index + 1}`);
        }
    });
    return runtime;
}

/** Seat 1's table for a match made by matchWith. */
function renderTableWith(setup, sendCommand = async () => {}) {
    const runtime = matchWith(setup);
    const { container } = render(
        <PlaySkipTable match={matchUpdateFor(runtime, 1, [], 0)} players={PLAYERS} me="mia" sendCommand={sendCommand} readOnly={false} />,
    );
    return container;
}

/** The lines under the build piles, such as ['next 5', 'empty · next 1', ...]. */
const pileHints = (table) => [...table.querySelectorAll('.pc-build__hint')].map((line) => line.textContent);
const handIn = (table) => [...table.querySelectorAll('[data-zone-id="hand:1"] .pk-card__big')].map((face) => face.textContent);

const previewText = (preview) => [...preview.childNodes].map((node) => node.textContent).join(' ');

/** What each whole build pile shows over its card, such as ['12 clears', '1 clears', '2', null]. */
function previewsIn(container) {
    return [...container.querySelectorAll('.pc-build')].map((pile) => {
        const preview = pile.querySelector('button.pc-build__slot .pc-build__preview');
        return preview && previewText(preview);
    });
}

/** What the halves of each build pile show, such as ['−2 5', '+2 9'], or [] for a pile that isn't split. */
function halvesIn(container) {
    return [...container.querySelectorAll('.pc-build')].map((pile) => {
        return [...pile.querySelectorAll('.pc-build__half .pc-build__preview')].map(previewText);
    });
}

const NO_HALVES = [[], [], [], []];

describe('PlaySkip play previews', () => {
    const handCard = (container) => container.querySelector('[data-zone-id="hand:1"] button.pk-card');

    it.each([
        ['a number only on the piles that need it', 'NUMBER_5', [4, 11, 0, 4], ['5', null, null, '5']],
        ['a 12 clearing its pile', 'NUMBER_12', [11, 4, 0, 0], ['12 clears', null, null, null]],
        ['a +1 on every pile', 'PLUS_1', [4, 11, 0, 7], ['5', '12 clears', '1', '8']],
        ['+2 landing on 12 and going past it', 'PLUS_2', [10, 11, 0, 3], ['12 clears', '1 clears', '2', '5']],
        ['−1 emptying a pile and wrapping below 0', 'MINUS_1', [1, 0, 5, 11], ['0', '11', '4', '10']],
        ['×2 landing on 12 and going past it, but not on an empty pile', 'TIMES_2', [0, 6, 7, 5], [null, '12 clears', '2 clears', '10']],
        ['÷2 rounding, and emptying a pile, but not on an empty one', 'DIVIDE_2', [1, 7, 8, 0], ['0', '3', '4', null]],
    ])('shows %s', (_, key, piles, previews) => {
        const container = renderTableWith({ hand: [key, 'NUMBER_9'], piles });
        expect(previewsIn(container)).toEqual([null, null, null, null]);

        fireEvent.click(handCard(container));
        expect(previewsIn(container)).toEqual(previews);
        expect(halvesIn(container)).toEqual(NO_HALVES);

        fireEvent.click(handCard(container));
        expect(previewsIn(container)).toEqual([null, null, null, null]);
    });

    it('shows them while the card is dragged, and not after it is dropped elsewhere', async () => {
        const container = renderTableWith({ hand: ['PLUS_2'], piles: [10, 11, 0, 3] });
        const handle = handCard(container).closest('[data-draggable]');

        fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 100, clientY: 400 });
        expect(previewsIn(container)).toEqual([null, null, null, null]);
        fireEvent.pointerMove(window, { pointerId: 1, clientX: 120, clientY: 200 });
        expect(previewsIn(container)).toEqual(['12 clears', '1 clears', '2', '5']);
        fireEvent.pointerUp(window, { pointerId: 1, clientX: 120, clientY: 200 });
        expect(previewsIn(container)).toEqual([null, null, null, null]);

        // A drop swallows the click that follows it until the next task, which would be the next test's.
        await new Promise((resolve) => setTimeout(resolve, 0));
    });

    it('says the whole play in the label, and keeps the line under each pile as it was', () => {
        const container = renderTableWith({ hand: ['PLUS_2'], piles: [10, 11, 0, 3] });
        const linesUnder = () => [...container.querySelectorAll('.pc-build__hint')].map((line) => line.textContent);
        const linesBefore = linesUnder();
        expect(linesBefore).toEqual(['next 11', 'next 12 · clears', 'empty · next 1', 'next 4']);

        fireEvent.click(handCard(container));
        const labels = [...container.querySelectorAll('button.pc-build__slot')].map((button) => button.getAttribute('aria-label'));
        expect(labels).toEqual([
            'Play on build pile 1 (+2 makes 12 · clears)',
            'Play on build pile 2 (+2 makes it 1 · clears)',
            'Play on build pile 3 (+2 makes it 2)',
            'Play on build pile 4 (+2 makes it 5)',
        ]);
        expect(linesUnder()).toEqual(linesBefore);
        for (const preview of container.querySelectorAll('.pc-build__preview')) {
            expect(preview.getAttribute('aria-hidden')).toBe('true');
        }
    });

    it.each(['TIMES_2', 'DIVIDE_2'])('neither lights an empty pile for %s nor takes it there', (key) => {
        const litFor = (piles) => {
            const container = renderTableWith({ hand: [key], piles });
            fireEvent.click(handCard(container));
            const lit = [...container.querySelectorAll('.pc-build [data-targetable]')];
            expect(container.querySelectorAll('.pc-build [data-drop-key]')).toHaveLength(lit.length);
            return lit.map((slot) => slot.getAttribute('data-drop-key'));
        };
        expect(litFor([0, 3, 0, 5])).toEqual(['build:2', 'build:4']);
        expect(litFor([0, 0, 0, 0])).toEqual([]);
    });

    it.each(['TIMES_2', 'DIVIDE_2'])('hints that %s on your stock can be played only once a pile has cards', (key) => {
        const isHinted = (piles) => {
            const container = renderTableWith({ hand: ['NUMBER_9'], piles, stockTop: key });
            return container.querySelector('[data-zone-id="stock:1"] .pc-playable') !== null;
        };
        expect(isHinted([0, 0, 0, 0])).toBe(false);
        expect(isHinted([0, 3, 0, 0])).toBe(true);
    });

    it('shows 0 on an empty build pile, and leaves empty discard piles blank', () => {
        const container = renderTableWith({ hand: ['NUMBER_9'], piles: [0, 3, 0, 0] });
        expect([...container.querySelectorAll('.pc-build__empty')].map((slot) => slot.textContent)).toEqual(['0', '0', '0']);
        expect([...container.querySelectorAll('.pc-discard__empty')].map((slot) => slot.textContent)).toEqual(['', '', '', '']);
    });
});

describe('PlaySkip piles split for a ±', () => {
    const plusOrMinus = (container) => container.querySelector('[data-zone-id="hand:1"] button.pk-card');
    const halfAt = (container, place) => container.querySelector(`button[data-drop-key="${place}"]`);
    const placesLit = (container) => [...container.querySelectorAll('[data-drop-hover]')].map((place) => place.getAttribute('data-drop-key'));

    it.each([
        [
            'what minus and plus make of each pile, a full and an emptied one too',
            'PLUS_OR_MINUS_2', [10, 2, 0, 11], [['−2 8', '+2 12 clears'], ['−2 0', '+2 4'], ['−2 10', '+2 2'], ['−2 9', '+2 1 clears']],
        ],
        [
            'two halves even when both ways make the same number',
            'PLUS_OR_MINUS_6', [3, 6, 0, 9], [['−6 9', '+6 9'], ['−6 0', '+6 12 clears'], ['−6 6', '+6 6'], ['−6 3', '+6 3 clears']],
        ],
        [
            'a ±12 going all the way round',
            'PLUS_OR_MINUS_12', [0, 5, 11, 1], [['−12 0', '+12 12 clears'], ['−12 5', '+12 5 clears'], ['−12 11', '+12 11 clears'], ['−12 1', '+12 1 clears']],
        ],
    ])('shows %s', (_, key, piles, halves) => {
        const container = renderTableWith({ hand: [key, 'NUMBER_9'], piles });
        expect(halvesIn(container)).toEqual(NO_HALVES);

        fireEvent.click(plusOrMinus(container));
        expect(halvesIn(container)).toEqual(halves);
        expect(previewsIn(container)).toEqual([null, null, null, null]);

        fireEvent.click(plusOrMinus(container));
        expect(halvesIn(container)).toEqual(NO_HALVES);
    });

    it('splits only the piles with cards for a ×÷, ÷ on the left, and plays the half that is tapped', async () => {
        const sendCommand = vi.fn(async () => {});
        const options = { deck: { ...playSkip.defaultOptions.deck, TIMES_OR_DIVIDE_2: 2 } };
        const container = renderTableWith({ hand: ['TIMES_OR_DIVIDE_2', 'NUMBER_9'], piles: [7, 0, 1, 6], options }, sendCommand);
        const [timesOrDivide] = within(container).getAllByRole('button', { name: 'times or divide 2' });

        fireEvent.click(timesOrDivide);
        expect(halvesIn(container)).toEqual([['÷2 3', '×2 2 clears'], [], ['÷2 0', '×2 2'], ['÷2 3', '×2 12 clears']]);
        expect(previewsIn(container)).toEqual([null, null, null, null]);
        expect(within(container).getByRole('img', { name: 'Build pile 2: empty' })).toBeInTheDocument();

        await act(async () => fireEvent.click(halfAt(container, 'build:1:DIVIDE')));
        expect(sendCommand.mock.calls).toEqual([[expect.objectContaining({ buildPile: 1, operation: 'DIVIDE' })]]);
    });

    it('makes each half a button that says its play, in a group named after the pile', () => {
        const container = renderTableWith({ hand: ['PLUS_OR_MINUS_2'], piles: [7, 0, 2, 11] });
        fireEvent.click(plusOrMinus(container));
        const buttonsIn = (pile) => {
            const group = within(within(container).getByRole('group', { name: pile }));
            // The pile's card isn't read out as well.
            expect(group.queryByRole('img')).toBeNull();
            return group.getAllByRole('button').map((button) => button.getAttribute('aria-label'));
        };
        expect(buttonsIn('Build pile 1: at 7')).toEqual(['Play on build pile 1 (−2 makes it 5)', 'Play on build pile 1 (+2 makes it 9)']);
        expect(buttonsIn('Build pile 2: empty')).toEqual(['Play on build pile 2 (−2 makes it 10)', 'Play on build pile 2 (+2 makes it 2)']);
        expect(buttonsIn('Build pile 3: at 2')).toEqual(['Play on build pile 3 (−2 empties it)', 'Play on build pile 3 (+2 makes it 4)']);
        expect(buttonsIn('Build pile 4: at 11')).toEqual(['Play on build pile 4 (−2 makes it 9)', 'Play on build pile 4 (+2 makes it 1 · clears)']);
    });

    it.each(['MINUS', 'PLUS'])('plays the card as a %s when that half is tapped, and when it is dropped there', async (operation) => {
        const place = `build:2:${operation}`;
        const setup = { hand: ['PLUS_OR_MINUS_2', 'NUMBER_9'], piles: [7, 4, 0, 11] };
        const command = { type: 'playCard', cardId: expect.any(Number), buildPile: 2, operation };

        const sendTapped = vi.fn(async () => {});
        const tapped = renderTableWith(setup, sendTapped);
        fireEvent.click(plusOrMinus(tapped));
        await act(async () => fireEvent.click(halfAt(tapped, place)));
        expect(sendTapped.mock.calls).toEqual([[command]]);
        expect(halvesIn(tapped)).toEqual(NO_HALVES);

        const sendDropped = vi.fn(async () => {});
        const dropped = renderTableWith(setup, sendDropped);
        await dragCard(plusOrMinus(dropped), () => halfAt(dropped, place));
        expect(sendDropped.mock.calls).toEqual([[command]]);
    });

    it('lights up the half under the pointer, and plays the one it is over at the end', async () => {
        const sendCommand = vi.fn(async () => {});
        const container = renderTableWith({ hand: ['PLUS_OR_MINUS_2', 'NUMBER_9'], piles: [7, 4, 0, 11] }, sendCommand);
        const { elementFromPoint } = document;
        onTestFinished(() => {
            document.elementFromPoint = elementFromPoint;
        });
        // As if build pile 2 were there from x = 100 to x = 180: its halves meet at 140.
        document.elementFromPoint = (x) => {
            if (x < 100 || x >= 180) {
                return container;
            }
            return halfAt(container, x < 140 ? 'build:2:MINUS' : 'build:2:PLUS');
        };
        const litAt = async (clientX) => {
            await act(async () => fireEvent.pointerMove(window, { pointerId: 1, clientX, clientY: 200 }));
            return placesLit(container);
        };

        await act(async () => fireEvent.pointerDown(plusOrMinus(container).closest('[data-draggable]'), { button: 0, pointerId: 1, clientX: 60, clientY: 400 }));
        expect(await litAt(80)).toEqual([]);
        expect(await litAt(100)).toEqual(['build:2:MINUS']);
        expect(await litAt(139)).toEqual(['build:2:MINUS']);
        expect(await litAt(140)).toEqual(['build:2:PLUS']);
        expect(await litAt(180)).toEqual([]);
        expect(await litAt(179)).toEqual(['build:2:PLUS']);
        await act(async () => fireEvent.pointerUp(window, { pointerId: 1, clientX: 179, clientY: 200 }));
        expect(sendCommand.mock.calls).toEqual([[expect.objectContaining({ buildPile: 2, operation: 'PLUS' })]]);

        // A drop swallows the click that follows it until the next task, which would be the next test's.
        await new Promise((resolve) => setTimeout(resolve, 0));
    });

    it('counts from the real number of a pile while its top card is still on its way there', async () => {
        const runtime = matchWith({ hand: ['PLUS_OR_MINUS_2', 'PLUS_OR_MINUS_2', 'NUMBER_9'], piles: [5, 0, 0, 0] });
        const { at, play } = openTables(runtime, PLAYERS);
        await play(1, 'PLUS_OR_MINUS_2', 1, 'PLUS');

        fireEvent.click(plusOrMinus(at(1)));
        // Animations aren't skipped here, so the first ± is still flying: the pile is drawn without it.
        expect(within(at(1)).getByRole('group', { name: 'Build pile 1: at 5' })).toBeTruthy();
        expect(halvesIn(at(1))[0]).toEqual(['−2 5', '+2 9']);
    });
});

describe('PlaySkip host options', () => {
    it.each([1, 4, 6])('draws the %i discard piles each player of the match has, and takes a card onto any of yours', (discardPiles) => {
        const container = renderTableWith({ hand: ['NUMBER_9'], piles: [0, 0, 0, 0], options: { discardPiles } });
        expect(container.querySelectorAll('.pc-opp-discard')).toHaveLength(discardPiles);
        expect(container.querySelectorAll('.pc-discard')).toHaveLength(discardPiles);

        fireEvent.click(container.querySelector('[data-zone-id="hand:1"] button.pk-card'));
        expect(container.querySelectorAll('button.pc-discard[data-targetable]')).toHaveLength(discardPiles);
    });

    it('makes more room only for more than five cards or four piles', () => {
        const roomMadeWith = (options) => {
            const container = renderTableWith({ hand: ['NUMBER_9'], piles: [0, 0, 0, 0], options });
            const { bigHand, manyPiles } = container.querySelector('.pc-table').dataset;
            return { forHand: bigHand !== undefined, forPiles: manyPiles !== undefined };
        };
        expect(roomMadeWith({ handSize: 5, discardPiles: 4 })).toEqual({ forHand: false, forPiles: false });
        expect(roomMadeWith({ handSize: 6, discardPiles: 4 })).toEqual({ forHand: true, forPiles: false });
        expect(roomMadeWith({ handSize: 5, discardPiles: 5 })).toEqual({ forHand: false, forPiles: true });
    });
});

// --- Taking a play back -------------------------------------------------------------------

const THREE_PLAYERS = [...PLAYERS, { seat: 3, playerId: 'raf', name: 'Raf', color: '#d0568f', online: true }];
// Cards take a moment to land, and a callout waits for the flights before it. On a busy machine that
// takes far longer than waitFor's usual second.
const SETTLE_TIMEOUT_MS = 10_000;
const UNDO_TIMEOUT_MS = 30_000;

/** The first legal move of `seat` that puts a card with this key on this build pile, a ± as `operation`. */
function playOf(runtime, seat, key, buildPile, operation) {
    const { cards } = runtime.getStateForTests();
    return wireMoves(runtime, seat).find(({ command }) => {
        return command.buildPile === buildPile && command.operation === operation && cards.get(command.cardId).key === key;
    });
}

/**
 * Everybody's table in one match: what a player does in theirs reaches the others as the server's
 * updates do. at(seat) is a player's table; tap and play are what they do there.
 */
function openTables(runtime, players) {
    const tables = new Map();
    // Not 0: a new match opens with the "Your turn" callout, which the others would wait behind.
    let commandCount = 1;
    const at = (seat) => tables.get(seat).container;

    function tableFor(player, events) {
        return (
            <PlaySkipTable
                match={matchUpdateFor(runtime, player.seat, events, commandCount)}
                players={players}
                me={player.playerId}
                sendCommand={(command) => send(player.seat, command)}
                readOnly={false}
            />
        );
    }

    async function send(seat, command) {
        const result = runtime.dispatch({ ...command, playerId: seat });
        expect(result.ok).toBe(true);
        commandCount += 1;
        for (const player of players) {
            tables.get(player.seat).rerender(tableFor(player, result.events));
        }
    }

    async function tap(seat, name) {
        fireEvent.click(within(at(seat)).getByRole('button', { name }));
        await letFlightsLand();
    }

    async function play(seat, key, buildPile, operation) {
        selectAndTarget(at(seat), playOf(runtime, seat, key, buildPile, operation), runtime.view(seat));
        await letFlightsLand();
    }

    async function discard(seat, key, discardPile) {
        const { cards } = runtime.getStateForTests();
        const move = wireMoves(runtime, seat).find(({ command }) => command.discardPile === discardPile && cards.get(command.cardId).key === key);
        selectAndTarget(at(seat), move, runtime.view(seat));
        await letFlightsLand();
    }

    for (const player of players) {
        tables.set(player.seat, render(tableFor(player, [])));
    }
    return { at, tap, play, discard };
}

describe('PlaySkip Swap', () => {
    const setup = {
        hand: ['SWAP', 'NUMBER_4', 'NUMBER_1', 'NUMBER_7'],
        piles: [0, 0, 0, 0],
        options: { stockSize: 2, deck: { ...playSkip.defaultOptions.deck, SWAP: 5 } },
    };

    it('distinguishes actions from arithmetic cards and explains a last-card play', () => {
        const table = renderTableWith({ ...setup, hand: ['SWAP'] });
        const hand = within(table.querySelector('[data-zone-id="hand:1"]'));
        fireEvent.click(hand.getByRole('button', { name: 'Swap' }));
        expect(table.querySelector('.pc-actions__hint')).toHaveTextContent('empty and refill');
        const withSwap = { ...DEFINITIONS, SWAP: { tags: ['action'] } };
        expect(faceOf({ key: 'PLUS_1' }, withSwap).label).toBe('Build pile');
        expect(shortLabel({ key: 'SWAP' })).toBe('⇄');
    });

    it('keeps the four build piles alone without actions and accepts drops on the extra pile with Swap', async () => {
        const ordinary = renderTableWith({ hand: ['NUMBER_1'], piles: setup.piles });
        expect(ordinary.querySelectorAll('.pc-build')).toHaveLength(4);
        expect(ordinary.querySelector('[data-zone-id="action"]')).toBeNull();

        const send = vi.fn(async () => {});
        const table = renderTableWith(setup, send);
        expect(table.querySelectorAll('.pc-build')).toHaveLength(4);
        expect(within(table).getByRole('img', { name: 'Action pile, empty' })).toBeInTheDocument();
        const hand = within(table.querySelector('[data-zone-id="hand:1"]'));
        const swap = hand.getByRole('button', { name: 'Swap' });
        await dragCard(swap, () => table.querySelector('[data-zone-id="action"] button'));
        expect(send.mock.calls).toEqual([[{ type: 'playSwap', cardId: expect.any(Number) }]]);
    });

    it('lets the owner select, deselect and replace multiple cards and carry on building', async () => {
        const runtime = matchWith(setup);
        const { at, tap } = openTables(runtime, PLAYERS);
        const hand = () => within(at(1).querySelector('[data-zone-id="hand:1"]'));
        const choose = (name) => fireEvent.click(hand().getByRole('button', { name }));
        const before = runtime.view(1).zones['hand:1'].cards;
        choose('Swap');
        expect(at(1).querySelector('.pc-build button')).toBeNull();
        await tap(1, 'Play Swap on Action pile');
        expect(runtime.view(1).turn.phase).toBe('swap');
        expect(at(2).querySelector('.pc-actions__hint')).toHaveTextContent('Mia is choosing cards to swap');
        expect(within(at(1)).getByRole('button', { name: 'Keep hand' })).toBeEnabled();
        expect(within(at(2)).queryByText('Keep hand')).toBeNull();
        expect(at(2).querySelector('[data-zone-id="action"] button')).toBeNull();
        expect(at(1).querySelector('.pc-actions button')).toBeNull();
        expect(at(1).querySelector('.pc-turn-banner')).toHaveTextContent('Your turn');
        // A second tap on the pile just played on must not use the Swap up.
        await tap(1, 'Pick cards');
        expect(runtime.view(1).turn.phase).toBe('swap');
        expect(at(1).querySelector('[data-draggable]')).toBeNull();
        choose('4');
        expect(within(at(1)).getByRole('button', { name: 'Confirm 1 card to swap' })).toBeInTheDocument();
        choose('1');
        choose('7');
        choose('1');
        expect(hand().getByRole('button', { name: '1' })).toHaveAttribute('aria-pressed', 'false');
        expect(hand().getAllByRole('button', { pressed: true })).toHaveLength(2);
        expect(runtime.view(1).zones['hand:1'].cards).toEqual(before.slice(1));
        await tap(1, 'Confirm 2 cards to swap');
        expect(within(at(1)).getByRole('img', { name: 'Action pile, empty' })).toBeInTheDocument();
        const after = runtime.view(1).zones['hand:1'].cards;
        expect(after).toHaveLength(3);
        expect(after).toContainEqual(before[2]);
        expect(after).not.toContainEqual(before[1]);
        expect(after).not.toContainEqual(before[3]);
        expect(runtime.view(2).zones['hand:1']).toEqual({ count: 3 });
        expect(runtime.view(1).turn).toEqual({ playerId: 1, phase: 'play' });
        fireEvent.click(hand().getAllByRole('button')[0]);
        expect(at(1).querySelectorAll('.pc-build button')).toHaveLength(4);
    });

    it('caps the choice at the draw pile and lets the player keep their hand', async () => {
        const runtime = matchWith(setup);
        const { zones } = runtime.getStateForTests();
        for (const id of zones.cardsIn('deck').slice(1)) {
            zones.move(id, 'discard:2:1', NO_EVENTS);
        }
        const { at, tap } = openTables(runtime, PLAYERS);
        const hand = () => within(at(1).querySelector('[data-zone-id="hand:1"]'));
        fireEvent.click(hand().getByRole('button', { name: 'Swap' }));
        await tap(1, 'Play Swap on Action pile');
        const before = zones.cardsIn('hand:1');
        fireEvent.click(hand().getByRole('button', { name: '4' }));
        expect(hand().getByRole('button', { name: '7' })).toBeDisabled();
        fireEvent.click(hand().getByRole('button', { name: '4' }));
        expect(hand().getByRole('button', { name: '7' })).toBeEnabled();
        await tap(1, 'Keep hand');
        expect(zones.cardsIn('hand:1')).toEqual(before);
        expect(runtime.view(1).turn.phase).toBe('play');
    });
});

describe('PlaySkip Swap, choosing cards', () => {
    const openChoice = (sendCommand = async () => {}) => {
        const runtime = matchWith({
            hand: ['SWAP', 'NUMBER_4', 'NUMBER_7'],
            piles: [0, 0, 0, 0],
            options: { stockSize: 2, deck: { ...playSkip.defaultOptions.deck, SWAP: 5 } },
        });
        const { command } = runtime.legalMoves(1).find((move) => move.command.type === 'playSwap');
        const swapCardId = command.cardId;
        const table = () => (
            <PlaySkipTable match={matchUpdateFor(runtime, 1, [], 0)} players={PLAYERS} me="mia" sendCommand={sendCommand} readOnly={false} />
        );
        const redraw = () => view.rerender(table());
        const playSwap = () => {
            expect(runtime.dispatch(command).ok).toBe(true);
        };
        playSwap();
        const view = render(table());
        return { runtime, swapCardId, redraw, playSwap };
    };
    const handCardNamed = (name) => within(document.querySelector('[data-zone-id="hand:1"]')).getByRole('button', { name });
    const pile = (name) => screen.getByRole('button', { name });

    it('sends the choice once, however often the pile is tapped', async () => {
        const answers = [];
        const send = vi.fn(() => new Promise((resolve) => answers.push(resolve)));
        const { swapCardId } = openChoice(send);
        fireEvent.click(handCardNamed('4'));

        fireEvent.click(pile('Confirm 1 card to swap'));
        fireEvent.click(pile('Confirm 1 card to swap'));

        expect(send.mock.calls).toEqual([[{ type: 'finishSwap', swapCardId, cardIds: [expect.any(Number)] }]]);
        expect(pile('Confirm 1 card to swap')).toHaveAttribute('aria-disabled', 'true');
        expect(pile('Keep hand')).toBeDisabled();
        await act(async () => answers[0]());
    });

    it('keeps the cards picked when the server refuses, and through an update', async () => {
        const { redraw } = openChoice(async () => {
            throw new Error('No connection');
        });
        fireEvent.click(handCardNamed('4'));
        await act(async () => fireEvent.click(pile('Confirm 1 card to swap')));
        redraw();

        expect(pile('Confirm 1 card to swap')).toHaveAttribute('aria-disabled', 'false');
        expect(handCardNamed('4')).toHaveAttribute('aria-pressed', 'true');
    });

    it('starts the next Swap with nothing picked, even with the same card', () => {
        const { runtime, swapCardId, redraw, playSwap } = openChoice();
        fireEvent.click(handCardNamed('4'));
        expect(runtime.dispatch({ type: 'finishSwap', playerId: 1, swapCardId, cardIds: [] }).ok).toBe(true);
        redraw();
        expect(screen.queryByRole('button', { name: 'Keep hand' })).toBeNull();

        runtime.getStateForTests().zones.move(swapCardId, 'hand:1', NO_EVENTS);
        playSwap();
        redraw();
        expect(pile('Pick cards')).toBeInTheDocument();
        expect(handCardNamed('4')).toHaveAttribute('aria-pressed', 'false');
    });

    it('brings the Action pile into view as the choice opens', () => {
        const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
        const { redraw } = openChoice();
        fireEvent.click(handCardNamed('4'));
        redraw();
        expect(scroll.mock.contexts).toEqual([pile('Confirm 1 card to swap')]);
        scroll.mockRestore();
    });
});

describe('PlaySkip undo', { timeout: UNDO_TIMEOUT_MS }, () => {
    const undoButton = (table) => within(table).queryByRole('button', { name: 'Undo' });
    const questionIn = (table) => within(table).queryByRole('alert')?.textContent ?? null;
    const hintIn = (table) => table.querySelector('.pc-actions__hint').textContent;
    const calloutIn = (table) => {
        const parts = table.querySelectorAll('.pk-moment__title, .pk-moment__detail');
        return [...parts].map((part) => part.textContent);
    };
    const eventually = (check) => waitFor(check, { timeout: SETTLE_TIMEOUT_MS });
    const seesPile = (table, hint) => eventually(() => expect(pileHints(table)[0]).toBe(hint));
    const seesCallout = (table, lines) => eventually(() => expect(calloutIn(table)).toEqual(lines));

    beforeEach(() => {
        const wasSkippingAnimations = MotionGlobalConfig.skipAnimations;
        MotionGlobalConfig.skipAnimations = true;
        onTestFinished(() => {
            MotionGlobalConfig.skipAnimations = wasSkippingAnimations;
        });
    });

    it('is offered to the player on turn, and only while a play can go back', async () => {
        const runtime = matchWith({ hand: ['PLUS_2', 'NUMBER_9'], piles: [0, 0, 0, 0], stockTop: 'NUMBER_1' });
        const { at, play } = openTables(runtime, PLAYERS);
        expect(undoButton(at(1))).toBeNull();

        await play(1, 'PLUS_2', 1);
        expect(undoButton(at(1))).not.toBeNull();
        expect(undoButton(at(2))).toBeNull();
        // Also while the next card is selected.
        fireEvent.click(at(1).querySelector('[data-zone-id="hand:1"] button.pk-card'));
        expect(within(at(1)).getByRole('button', { name: 'Cancel' })).toBeTruthy();
        expect(undoButton(at(1))).not.toBeNull();

        // A stock play turns up a new card.
        fireEvent.click(within(at(1)).getByRole('button', { name: 'Cancel' }));
        await play(1, 'NUMBER_1', 2);
        expect(undoButton(at(1))).toBeNull();
    });

    it('asks every other player, says who is still to approve, and puts the card back after the last', async () => {
        const runtime = matchWith({ hand: ['PLUS_2', 'NUMBER_9'], piles: [3, 0, 0, 0], players: [1, 2, 3] });
        const { at, tap, play } = openTables(runtime, THREE_PLAYERS);
        await play(1, 'PLUS_2', 1);
        await tap(1, 'Undo');
        expect(undoButton(at(1))).toBeNull();
        expect(hintIn(at(1))).toBe('Waiting for Jo and Raf to approve. Playing on drops the request.');
        const question = 'Mia wants to take back the +2 from pile 1';
        for (const seat of [2, 3]) {
            expect(questionIn(at(seat))).toBe(question);
            const answers = within(within(at(seat)).getByRole('group', { name: question })).getAllByRole('button');
            expect(answers.map((answer) => answer.textContent)).toEqual(['Approve', 'Decline']);
        }

        await tap(2, 'Approve');
        expect(questionIn(at(2))).toBeNull();
        expect(hintIn(at(2))).toBe('You approved. Waiting for Raf.');
        expect(hintIn(at(1))).toBe('Waiting for Raf to approve. Playing on drops the request.');
        expect(questionIn(at(3))).toBe(question);

        await tap(3, 'Approve');
        for (const seat of [1, 2, 3]) {
            expect(questionIn(at(seat))).toBeNull();
            await seesPile(at(seat), 'next 4');
        }
        await eventually(() => expect(handIn(at(1))).toEqual(['+2', '9']));
        await seesCallout(at(1), ['Taken back', 'You took back the +2 from pile 1']);
        await seesCallout(at(2), ['Taken back', 'Mia took back the +2 from pile 1']);
    });

    it('has its button and who still has to approve in the turn bar, which a phone shows without scrolling', async () => {
        const runtime = matchWith({ hand: ['PLUS_2', 'NUMBER_9'], piles: [3, 0, 0, 0], players: [1, 2, 3] });
        const { at, tap, play } = openTables(runtime, THREE_PLAYERS);
        const turnBar = within(at(1).querySelector('.pc-turnbar'));
        const status = turnBar.getByRole('status');
        await play(1, 'PLUS_2', 1);
        expect(turnBar.getByRole('button', { name: 'Undo' })).toBeTruthy();
        expect(status.textContent).toBe('Your turn');

        await tap(1, 'Undo');
        // The turn goes on meanwhile.
        expect(within(status).getByText('Your turn')).toBeTruthy();
        const line = within(status).getByText('Waiting for Jo and Raf');
        // A screen reader gets the whole sentence instead.
        expect(line.getAttribute('aria-hidden')).toBe('true');
        expect(within(status).getByText('Waiting for Jo and Raf to approve. Playing on drops the request.')).toBeTruthy();

        await tap(2, 'Approve');
        expect(line.textContent).toBe('Waiting for Raf');
        await tap(3, 'Decline');
        expect(status.textContent).toBe('Your turn');
    });

    it.each([
        ['names', ['Gus', 'Jo', 'Raf'], 'Waiting for Gus, Jo and Raf'],
        ['a number of players when their names are too long', ['Wilhelmina', 'Jo'], 'Waiting for 2 players'],
        ['even a long name when it is the only one', ['Bartholomew Featherstone'], 'Waiting for Bartholomew Featherstone'],
    ])('shows %s in the turn bar', (_, names, line) => {
        const players = names.map((name, index) => ({ seat: index + 2, name }));
        const waitingFor = players.map((player) => player.seat);
        expect(undoWaitingLine({ playerId: 1, waitingFor }, players, 1)).toBe(line);
    });

    it('leaves the play where it is when one player says no', async () => {
        const runtime = matchWith({ hand: ['PLUS_2', 'NUMBER_9'], piles: [3, 0, 0, 0], players: [1, 2, 3] });
        const { at, tap, play } = openTables(runtime, THREE_PLAYERS);
        await play(1, 'PLUS_2', 1);
        await tap(1, 'Undo');
        await tap(2, 'Decline');

        expect(undoButton(at(1))).toBeNull();
        expect(questionIn(at(3))).toBeNull();
        await seesPile(at(1), 'next 6');
        await seesCallout(at(1), ['The play stands', 'Jo said no']);
        await seesCallout(at(2), ['The play stands', 'You said no']);
        await seesCallout(at(3), ['The play stands', 'Jo said no']);
    });

    it('lets the player play on meanwhile, which drops the request', async () => {
        const runtime = matchWith({ hand: ['PLUS_2', 'PLUS_1', 'NUMBER_9'], piles: [3, 0, 0, 0] });
        const { at, tap, play } = openTables(runtime, PLAYERS);
        await play(1, 'PLUS_2', 1);
        await tap(1, 'Undo');
        await play(1, 'PLUS_1', 2);

        expect(questionIn(at(2))).toBeNull();
        expect(hintIn(at(2))).toBe('Mia is playing…');
        await seesCallout(at(2), ['The play stands', 'Mia played on']);
        // The new play can be asked about.
        await tap(1, 'Undo');
        expect(questionIn(at(2))).toBe('Mia wants to take back the +1 from pile 2');
    });

    it("isn't taken for a turn by the players who are asked", async () => {
        const runtime = matchWith({ hand: ['PLUS_2', 'NUMBER_9'], piles: [3, 0, 0, 0] });
        const { at, tap, play } = openTables(runtime, PLAYERS);
        await play(1, 'PLUS_2', 1);
        await tap(1, 'Undo');

        expect(wireMoves(runtime, 2)).toHaveLength(2);
        expect(at(2).querySelector('.pc-turn-glow')).toBeNull();
        expect(at(2).querySelector('.pc-turn-banner')).toBeNull();
        expect(at(2).querySelector('[data-my-turn]')).toBeNull();
        expect(calloutIn(at(2))).toEqual([]);
        // The player asking still has their turn.
        expect(at(1).querySelector('.pc-turn-banner')).not.toBeNull();
    });

    it('names a card that went into the deck with its pile, which the others never saw on the table', async () => {
        const runtime = matchWith({ hand: ['PLUS_2', 'NUMBER_9'], piles: [10, 0, 0, 0] });
        const { at, tap, play } = openTables(runtime, PLAYERS);
        await play(1, 'PLUS_2', 1);
        await seesPile(at(2), 'empty · next 1');
        await tap(1, 'Undo');
        expect(questionIn(at(2))).toBe('Mia wants to take back the +2 from pile 1');
        await tap(2, 'Approve');
        await seesPile(at(2), 'next 11');
        await seesCallout(at(2), ['Taken back', 'Mia took back the +2 from pile 1']);
    });

    it('takes a ± back as the card it is, to be played the other way', async () => {
        const runtime = matchWith({ hand: ['PLUS_OR_MINUS_2', 'NUMBER_9'], piles: [7, 0, 0, 0] });
        const { at, tap, play } = openTables(runtime, PLAYERS);
        const everybodySees = async (hint) => {
            await seesPile(at(1), hint);
            await seesPile(at(2), hint);
        };
        await play(1, 'PLUS_OR_MINUS_2', 1, 'MINUS');
        await everybodySees('next 6');

        await tap(1, 'Undo');
        expect(questionIn(at(2))).toBe('Mia wants to take back the ±2 from pile 1');
        await tap(2, 'Approve');
        await everybodySees('next 8');
        await eventually(() => expect(handIn(at(1))).toEqual(['±2', '9']));

        await play(1, 'PLUS_OR_MINUS_2', 1, 'PLUS');
        await everybodySees('next 10');
    });

    it.each([
        ['nudges a player who forgets their turn', false, ['Your turn']],
        ["doesn't nudge one who waits for answers", true, []],
    ])('%s', (_, isAsking, callout) => {
        vi.useFakeTimers();
        onTestFinished(() => vi.useRealTimers());
        const runtime = matchWith({ hand: ['PLUS_2', 'NUMBER_9'], piles: [3, 0, 0, 0] });
        runtime.dispatch({ ...playOf(runtime, 1, 'PLUS_2', 1).command, playerId: 1 });
        if (isAsking) {
            runtime.dispatch({ type: 'askUndo', playerId: 1 });
        }
        const { container } = render(
            <PlaySkipTable match={matchUpdateFor(runtime, 1, [], 2)} players={PLAYERS} me="mia" sendCommand={async () => {}} readOnly={false} />,
        );
        act(() => vi.advanceTimersByTime(20_100));
        expect(calloutIn(container)).toEqual(callout);
    });

    it('takes a discard back in the next turn, when everyone approves, also the player on turn', async () => {
        const runtime = matchWith({ hand: ['NUMBER_7', 'NUMBER_9'], piles: [0, 0, 0, 0], players: [1, 2, 3] });
        const { at, tap, discard } = openTables(runtime, THREE_PLAYERS);
        const statusIn = (table) => within(table).getByRole('status').textContent;
        await discard(1, 'NUMBER_7', 2);
        expect(undoButton(at(1))).not.toBeNull();
        expect(undoButton(at(2))).toBeNull();
        expect(at(1).querySelector('.pc-turn-banner')).toBeNull();

        await tap(1, 'Undo');
        const waiting = 'Waiting for Jo and Raf to approve. The discard stands if Jo plays on.';
        expect(hintIn(at(1))).toBe(waiting);
        expect(statusIn(at(1))).toBe(`${waiting}Waiting for Jo and Raf`);
        for (const seat of [2, 3]) {
            expect(questionIn(at(seat))).toBe('Mia wants to take back the 7 from their discard pile');
        }
        // Jo's turn goes on meanwhile.
        expect(at(2).querySelector('[data-my-turn]')).not.toBeNull();
        expect(at(2).querySelectorAll('[data-zone-id="hand:2"] button.pk-card').length).toBe(5);

        await tap(2, 'Approve');
        expect(hintIn(at(2))).toBe('You approved. Waiting for Raf. Playing on drops the request.');
        expect(at(2).querySelector('.pc-turn-banner__waiting').textContent).toBe('Waiting for Raf');
        await tap(3, 'Approve');
        await eventually(() => expect(handIn(at(1))).toEqual(['7', '9']));
        expect(at(1).querySelector('.pc-turn-banner')).not.toBeNull();
        expect(at(2).querySelector('.pc-turn-banner')).toBeNull();
        await eventually(() => expect(at(2).querySelectorAll('[data-zone-id="hand:2"] .pk-card')).toHaveLength(0));
        await seesCallout(at(1), ['Taken back', 'You took back the 7 from your discard pile']);
        await seesCallout(at(3), ['Taken back', 'Mia took back the 7 from their discard pile']);
    });

    it.each([
        ['one player says no', async ({ tap }) => tap(2, 'Decline'), 'said no'],
        ['the next player plays on', async ({ play }) => play(2, 'NUMBER_1', 1), 'played on'],
    ])('leaves a discard where it is when %s', async (_, answer, reason) => {
        const runtime = matchWith({ hand: ['NUMBER_7', 'NUMBER_9'], piles: [0, 0, 0, 0] });
        moveFromDeck(runtime, 'NUMBER_1', 'hand:2');
        const tables = openTables(runtime, PLAYERS);
        await tables.discard(1, 'NUMBER_7', 2);
        await tables.tap(1, 'Undo');
        await answer(tables);

        expect(undoButton(tables.at(1))).toBeNull();
        expect(questionIn(tables.at(2))).toBeNull();
        expect(hintIn(tables.at(1))).toBe('Jo is playing…');
        expect(handIn(tables.at(1))).toEqual(['9']);
        await seesCallout(tables.at(1), ['The discard stands', `Jo ${reason}`]);
    });

    it.each([
        ['nudges the player on turn who is asked and does nothing', false, ['Your turn']],
        ["doesn't nudge them once they have approved", true, []],
    ])('about a discard, %s', (_, hasApproved, callout) => {
        vi.useFakeTimers();
        onTestFinished(() => vi.useRealTimers());
        const runtime = matchWith({ hand: ['NUMBER_7', 'NUMBER_9'], piles: [0, 0, 0, 0], players: [1, 2, 3] });
        const { command } = wireMoves(runtime, 1).find((move) => move.command.type === 'discard');
        runtime.dispatch({ ...command, playerId: 1 });
        runtime.dispatch({ type: 'askUndo', playerId: 1 });
        if (hasApproved) {
            runtime.dispatch({ type: 'answerUndo', playerId: 2, cardId: command.cardId, approve: true });
        }
        const { container } = render(
            <PlaySkipTable match={matchUpdateFor(runtime, 2, [], 3)} players={THREE_PLAYERS} me="jo" sendCommand={async () => {}} readOnly={false} />,
        );
        act(() => vi.advanceTimersByTime(20_100));
        expect(calloutIn(container)).toEqual(callout);
    });

    it('says how each request ended', () => {
        const textOf = (ending, wasDiscard = false) => {
            const { title, detail } = undoMoment(ending, { card: '7', wasDiscard }, PLAYERS, 2);
            return [title, detail];
        };
        expect(textOf({ type: 'playUndone', playerId: 2, cardId: 5, discardPile: 3 }, true)).toEqual(['Taken back', 'You took back the 7 from your discard pile']);
        expect(textOf({ type: 'undoDropped', playerId: 2 }, true)).toEqual(['The discard stands', 'You played on']);
        expect(textOf({ type: 'playUndone', playerId: 1, cardId: 5, buildPile: 3 })).toEqual(['Taken back', 'Mia took back the 7 from pile 3']);
        expect(textOf({ type: 'undoAnswered', playerId: 2, approve: false })).toEqual(['The play stands', 'You said no']);
        expect(textOf({ type: 'undoDropped', playerId: 1 })).toEqual(['The play stands', 'Mia played on']);
    });
});

// --- Playing on before the server has answered ----------------------------------------------

describe('PlaySkip plays on their way', () => {
    const NOTHING = [];

    /** The places each of these cards can go: [[cardId, [place, ...]], ...]. */
    const placesFor = (cards, bySource) => cards.map(({ id }) => [id, [...targetsFor(bySource, id).keys()].sort()]);
    const valuesOf = (view) => readBuildPiles(view).map(countsFrom);

    /** The viewer's cards that could be played next. Of a refill or a new stock card only the server knows what it is. */
    function knownCards(shown, seat) {
        const { hand, stock, discards } = readOwnBoard(shown, seat);
        return [...hand, stock.top, ...discards.map(({ cards }) => cards.at(-1))].filter(Boolean);
    }

    /** One of the moves on offer: onto a build pile if there is one, else a discard. */
    function pickMove(offered, number) {
        const moves = [...offered.values()].flat();
        const builds = moves.filter((move) => move.command.type === 'playCard');
        const choices = builds.length > 0 ? builds : moves;
        return choices[number % choices.length];
    }

    /**
     * Up to three plays in a row for the seat on turn, picked from what is offered without asking the server in
     * between. Checks what is drawn and offered against the match after each. Returns how many plays it made.
     */
    function playAhead(runtime, round) {
        const seat = runtime.view(1).turn.playerId;
        const view = runtime.view(seat);
        const legalMoves = wireMoves(runtime, seat);
        const plays = [];
        while (plays.length < 3 && !runtime.outcome()) {
            const shown = withPlays(view, plays);
            const offered = movesToOffer(legalMoves, plays, shown, seat);
            const real = wireMoves(runtime, seat);
            const known = knownCards(shown, seat);
            expect(valuesOf(shown)).toEqual(valuesOf(runtime.view(seat)));
            expect(placesFor(known, offered)).toEqual(placesFor(known, movesBySource(real)));

            const move = pickMove(offered, round + plays.length);
            if (!move) {
                break;
            }
            const { command } = sameMove(real, move);
            expect(runtime.dispatch({ ...command, playerId: seat }).ok).toBe(true);
            plays.push(move);
            if (command.type === 'discard') {
                expect(movesToOffer(legalMoves, plays, withPlays(view, plays), seat).size).toBe(0);
                break;
            }
        }
        return plays.length;
    }

    it('draws and offers what the server will, all through a match', () => {
        const deck = { ...playSkip.defaultOptions.deck, MINUS_1: 12, TIMES_2: 12, DIVIDE_2: 12, PLUS_OR_MINUS_2: 12 };
        const runtime = GameRuntime.create(playSkip, { players: [1, 2], options: { stockSize: 12, stepCards: true, deck }, seed: 'ahead' });
        const lengths = new Set();
        for (let round = 0; !runtime.outcome() && round < 2000; round += 1) {
            lengths.add(playAhead(runtime, round));
        }
        expect(runtime.outcome()).not.toBeNull();
        expect(lengths).toContain(3);
    });

    it('flies the cards of a refill beside the twelve of the pile that clears', () => {
        const events = [];
        for (let cardId = 1; cardId <= 12; cardId += 1) {
            events.push(moved(cardId, 'build:1', 'deck'));
        }
        events.push({ type: 'buildPileCleared', pileNumber: 1 }, moved(21, 'deck', 'hand:1'), moved(22, 'deck', 'hand:1'));
        const delays = new Map();
        const renderCard = (flight) => {
            delays.set(flight.cardId, flight.delay);
            return null;
        };
        function Flights() {
            useFlights(events, NOTHING, { isBigMoment, renderCard });
            return ['build:1', 'deck', 'hand:1'].map((zoneId) => <Pile key={zoneId} zoneId={zoneId} />);
        }
        render(<Flights />, { wrapper: ZoneTransitionProvider });
        expect([delays.get(1), delays.get(12), delays.get(21), delays.get(22)]).toEqual([0, 990, 0, 60]);
    });

    it('never shows a tapped card in its place before it flies there', () => {
        const wasFlying = [];
        function Flights({ tapFlight }) {
            wasFlying.push(useFlights(NOTHING, tapFlight, {}).has(tapFlight[0]?.cardId));
            return ['hand:1', 'build:1'].map((zoneId) => <Pile key={zoneId} zoneId={zoneId} />);
        }
        const { rerender } = render(<Flights tapFlight={NOTHING} />, { wrapper: ZoneTransitionProvider });
        const drawsBefore = wasFlying.length;
        rerender(<Flights tapFlight={[moved(5, 'hand:1', 'build:1')]} />);
        expect(document.querySelectorAll('.pk-flight')).toHaveLength(1);
        expect(new Set(wasFlying.slice(drawsBefore))).toEqual(new Set([true]));

        // One with nowhere to fly from just shows.
        rerender(<Flights tapFlight={[moved(6, 'hand:9', 'build:1')]} />);
        expect(wasFlying.at(-1)).toBe(false);
    });
});

/**
 * Seat 1's table on a slow connection: a command stays on its way until the test calls accept() or
 * refuse(). drop and tap play a card, named by the zone it is in and what its face says.
 */
function openSlowTable(runtime) {
    let commandCount = 1;
    let answer = null;
    const sendCommand = vi.fn(() => new Promise((resolve, reject) => {
        answer = { resolve, reject };
    }));
    const tableFor = (events) => (
        <PlaySkipTable match={matchUpdateFor(runtime, 1, events, commandCount)} players={PLAYERS} me="mia" sendCommand={sendCommand} readOnly={false} />
    );
    const { container, rerender, unmount } = render(tableFor([]));

    const cardIn = (zoneId, face) => within(container.querySelector(`[data-zone-id="${zoneId}"]`)).queryByRole('button', { name: face });
    const placeAt = (place) => container.querySelector(`button[data-drop-key="${place}"]`);

    async function drop(zoneId, face, place) {
        await dragCard(cardIn(zoneId, face), () => placeAt(place));
        // A drop swallows the click that follows it, until the next task.
        await new Promise((resolve) => setTimeout(resolve, 0));
    }

    async function tap(zoneId, face, place) {
        fireEvent.click(cardIn(zoneId, face));
        await act(async () => fireEvent.click(placeAt(place)));
    }

    /** The server takes the command. Like the real one, it sends the new match and then the answer. */
    async function accept() {
        const { ok, events } = runtime.dispatch({ ...sendCommand.mock.lastCall[0], playerId: 1 });
        expect(ok).toBe(true);
        commandCount += 1;
        rerender(tableFor(events));
        await settle();
    }

    async function settle() {
        await act(async () => answer.resolve());
    }

    async function refuse(message) {
        await act(async () => answer.reject(new Error(message)));
    }

    const isDraggable = (zoneId, face) => Boolean(cardIn(zoneId, face)?.closest('[data-draggable]'));
    /** The commands sent so far, by what was played: ['playCard', 'discard']. */
    const typesSent = () => sendCommand.mock.calls.map(([command]) => command.type);

    return { table: container, sendCommand, cardIn, isDraggable, typesSent, drop, tap, accept, settle, refuse, unmount };
}

describe('PlaySkip playing on before the answer', () => {
    const refusals = () => {
        const spy = vi.spyOn(toast, 'error');
        onTestFinished(() => spy.mockRestore());
        return spy;
    };

    it('draws a dropped card on its pile and lets the next one be dragged, both at once', async () => {
        const runtime = matchWith({ hand: ['NUMBER_4', 'NUMBER_9'], piles: [3, 0, 0, 0], stockTop: 'NUMBER_5' });
        moveFromDeck(runtime, 'NUMBER_5', 'discard:1:2');
        const { table, isDraggable, typesSent, drop } = openSlowTable(runtime);
        expect(isDraggable('stock:1', '5')).toBe(false);
        await drop('hand:1', '4', 'build:1');

        expect(typesSent()).toEqual(['playCard']);
        expect(pileHints(table)[0]).toBe('next 5');
        expect(handIn(table)).toEqual(['9']);
        expect(isDraggable('hand:1', '9')).toBe(true);
        expect(isDraggable('stock:1', '5')).toBe(true);
        expect(isDraggable('discard:1:2', '5')).toBe(true);
    });

    it('sends the plays that wait one by one, in the order they were made', async () => {
        const runtime = matchWith({ hand: ['NUMBER_4', 'PLUS_OR_MINUS_2', 'NUMBER_9'], piles: [3, 0, 0, 0], stockTop: 'NUMBER_5' });
        const { table, sendCommand, cardIn, typesSent, drop, tap, accept } = openSlowTable(runtime);
        await drop('hand:1', '4', 'build:1');
        await drop('stock:1', '5', 'build:1');
        // The next stock card is face down until the server says what it is.
        expect(cardIn('stock:1', /./)).toBeNull();
        await tap('hand:1', '±2', 'build:1:PLUS');
        await drop('hand:1', '9', 'discard:1:3');
        expect(typesSent()).toEqual(['playCard']);
        expect(handIn(table)).toEqual([]);

        await accept();
        expect(typesSent()).toEqual(['playCard', 'playCard']);
        expect(pileHints(table)[0]).toBe('next 6');
        await accept();
        expect(sendCommand.mock.lastCall[0]).toMatchObject({ buildPile: 1, operation: 'PLUS' });
        await accept();
        expect(sendCommand.mock.lastCall[0]).toMatchObject({ type: 'discard', discardPile: 3 });
        await accept();
        expect(typesSent()).toHaveLength(4);
        expect(runtime.view(1).buildPiles[0].value).toBe(7);
        expect(runtime.view(1).turn.playerId).toBe(2);
    });

    it.each(["You can't do that now", 'The connection dropped'])('puts every card back when the first play fails: %s', async (message) => {
        const errors = refusals();
        const runtime = matchWith({ hand: ['NUMBER_9', 'NUMBER_4', 'NUMBER_5'], piles: [3, 0, 0, 0] });
        const { table, isDraggable, typesSent, drop, refuse } = openSlowTable(runtime);
        await drop('hand:1', '4', 'build:1');
        await drop('hand:1', '5', 'build:1');
        await refuse(message);

        expect(errors.mock.calls).toEqual([[message]]);
        expect(typesSent()).toEqual(['playCard']);
        expect(handIn(table)).toEqual(['9', '4', '5']);
        expect(pileHints(table)[0]).toBe('next 4');
        expect(isDraggable('hand:1', '4')).toBe(true);
    });

    it('puts a waiting card back, and says so, when it no longer fits', async () => {
        const errors = refusals();
        const runtime = matchWith({ hand: ['NUMBER_4', 'NUMBER_9'], piles: [3, 8, 0, 0] });
        const { table, typesSent, drop, accept } = openSlowTable(runtime);
        await drop('hand:1', '4', 'build:1');
        await drop('hand:1', '9', 'build:2');
        moveFromDeck(runtime, 'NUMBER_9', 'build:2');
        await accept();

        expect(errors.mock.calls).toEqual([["The 9 can't go there now"]]);
        expect(typesSent()).toEqual(['playCard']);
        expect(handIn(table)).toEqual(['9']);
        expect(pileHints(table).slice(0, 2)).toEqual(['next 5', 'next 10']);
    });

    it('plays on from the stock while a refill is coming', async () => {
        const runtime = matchWith({ hand: ['NUMBER_4'], piles: [3, 0, 0, 0], stockTop: 'NUMBER_5' });
        const { table, typesSent, drop, accept } = openSlowTable(runtime);
        await drop('hand:1', '4', 'build:1');
        expect(handIn(table)).toEqual([]);
        expect(within(table).queryByText('Your hand is empty')).toBeNull();
        await drop('stock:1', '5', 'build:1');

        await accept();
        expect(handIn(table)).toHaveLength(5);
        expect(pileHints(table)[0]).toBe('next 6');
        await accept();
        expect(typesSent()).toEqual(['playCard', 'playCard']);
        expect(pileHints(table)[0]).toBe('next 6');
    });

    it('starts the next pile on one that is full', async () => {
        const runtime = matchWith({ hand: ['NUMBER_12', 'NUMBER_1', 'NUMBER_9'], piles: [11, 0, 0, 0] });
        const { table, drop, accept } = openSlowTable(runtime);
        await drop('hand:1', '12', 'build:1');
        expect(pileHints(table)[0]).toBe('12 · clears');
        await drop('hand:1', '1', 'build:1');
        expect(pileHints(table)[0]).toBe('next 2');

        await accept();
        expect(pileHints(table)[0]).toBe('next 2');
        await accept();
        expect(pileHints(table)[0]).toBe('next 2');
        expect(runtime.view(1).buildPiles[0].value).toBe(1);
    });

    it('sends nothing after the play that wins, and complains of nothing', async () => {
        const errors = refusals();
        const runtime = matchWith({ hand: ['NUMBER_9'], piles: [4, 8, 0, 0], stockTop: 'NUMBER_5' });
        const { zones } = runtime.getStateForTests();
        for (const cardId of zones.cardsIn('stock:1').slice(0, -1)) {
            zones.move(cardId, 'deck', NO_EVENTS);
        }
        const { table, typesSent, drop, accept } = openSlowTable(runtime);
        await drop('stock:1', '5', 'build:1');
        await drop('hand:1', '9', 'build:2');
        await accept();

        expect(table.querySelector('.pc-outcome')).not.toBeNull();
        expect(typesSent()).toEqual(['playCard']);
        expect(errors).not.toHaveBeenCalled();
    });

    it('queues Swap after a build, then waits for the server before offering the redraw', async () => {
        const runtime = matchWith({
            hand: ['NUMBER_1', 'SWAP', 'NUMBER_2'],
            piles: [0, 0, 0, 0],
            options: { stockSize: 2, deck: { ...playSkip.defaultOptions.deck, SWAP: 5 } },
        });
        const { table, drop, accept, typesSent, isDraggable } = openSlowTable(runtime);
        await drop('hand:1', '1', 'build:1');
        await drop('hand:1', 'Swap', 'action');
        expect(typesSent()).toEqual(['playCard']);
        expect(within(table).getByRole('img', { name: 'Action pile, Swap' })).toBeVisible();
        expect(isDraggable('hand:1', '2')).toBe(false);
        await accept();
        expect(typesSent()).toEqual(['playCard', 'playSwap']);
        expect(within(table).queryByText('Keep hand')).toBeNull();
        await accept();
        fireEvent.click(within(table).getByRole('button', { name: 'Keep hand' }));
        expect(typesSent()).toEqual(['playCard', 'playSwap', 'finishSwap']);
        await accept();
        expect(isDraggable('hand:1', '2')).toBe(true);
    });

    it('takes nothing more after a discard, or while a button waits for its answer', async () => {
        const hand = ['NUMBER_4', 'NUMBER_9', 'NUMBER_8'];
        const discarding = openSlowTable(matchWith({ hand, piles: [3, 0, 0, 0] }));
        await discarding.drop('hand:1', '9', 'discard:1:1');
        expect(handIn(discarding.table)).toEqual(['4', '8']);
        expect(discarding.isDraggable('hand:1', '4')).toBe(false);
        discarding.unmount();

        const { table, isDraggable, drop, accept } = openSlowTable(matchWith({ hand, piles: [3, 0, 0, 0] }));
        await drop('hand:1', '4', 'build:1');
        await accept();
        fireEvent.click(within(table).getByRole('button', { name: 'Undo' }));
        expect(isDraggable('hand:1', '9')).toBe(false);
        await accept();
        expect(isDraggable('hand:1', '9')).toBe(true);
    });

    it('sends nothing more from a table that is gone', async () => {
        const runtime = matchWith({ hand: ['NUMBER_4', 'NUMBER_5'], piles: [3, 0, 0, 0] });
        const { typesSent, drop, settle, unmount } = openSlowTable(runtime);
        await drop('hand:1', '4', 'build:1');
        await drop('hand:1', '5', 'build:1');
        unmount();
        await settle();
        expect(typesSent()).toEqual(['playCard']);
    });

    it('sounds a card as it is put down', async () => {
        const { drop, tap } = openSlowTable(matchWith({ hand: ['NUMBER_4', 'NUMBER_5', 'NUMBER_9'], piles: [3, 0, 0, 0] }));
        playFeedbackSound.mockClear();
        await drop('hand:1', '4', 'build:1');
        await tap('hand:1', '5', 'build:1');
        expect(playFeedbackSound.mock.calls).toEqual([[SHELL_CUES.cardMoved.sound], [SHELL_CUES.cardMoved.sound]]);
    });

    it('flies a tapped card once, and a dropped one, which is there already, not at all', async () => {
        const flights = () => document.querySelectorAll('.pk-flight').length;
        const hand = ['NUMBER_4', 'NUMBER_9'];
        const dropped = openSlowTable(matchWith({ hand, piles: [3, 0, 0, 0] }));
        await dropped.drop('hand:1', '4', 'build:1');
        expect(flights()).toBe(0);
        await dropped.accept();
        expect(flights()).toBe(0);
        dropped.unmount();

        const tapped = openSlowTable(matchWith({ hand, piles: [3, 0, 0, 0] }));
        await tapped.tap('hand:1', '4', 'build:1');
        expect(flights()).toBe(1);
        await tapped.accept();
        expect(flights()).toBe(1);
    });
});

describe('PlaySkip event cues', () => {
    const CUES = { ...SHELL_CUES, ...gamePluginFor('playskip').cues };
    const feltBy = (viewerId, event, view) => {
        const cue = cueFor(event, viewerId, CUES, { muted: false, volume: 1, haptics: true }, view);
        return cue && { sound: cue.sound, haptic: cue.haptic };
    };
    const NOTHING = { sound: null, haptic: null };

    /** Every event of a play by seat 1 and of taking it back, the pile having been cleared by it. */
    function playAndUndo() {
        const runtime = matchWith({ hand: ['PLUS_2', 'NUMBER_9'], piles: [10, 0, 0, 0] });
        const send = (command) => runtime.dispatch(command).events;
        const { command } = playOf(runtime, 1, 'PLUS_2', 1);
        const played = send({ ...command, playerId: 1 });
        const asked = send({ type: 'askUndo', playerId: 1 });
        const undone = send({ type: 'answerUndo', playerId: 2, cardId: command.cardId, approve: true });
        return { played, asked, undone, view: runtime.view(2) };
    }

    it("sounds a play for everyone but its player, who heard it as they put the card down", () => {
        const heardBy = (seat, from, to) => feltBy(seat, moved(5, from, to)).sound;
        for (const from of ['hand:1', 'stock:1', 'discard:1:3']) {
            expect([heardBy(1, from, 'build:2'), heardBy(2, from, 'build:2')]).toEqual([null, SHELL_CUES.cardMoved.sound]);
        }
        expect(heardBy(1, 'deck', 'hand:1')).toBe(SHELL_CUES.cardMoved.sound);
    });

    it('alerts everyone but the player asking', () => {
        const { asked, view } = playAndUndo();
        expect(feltBy(2, asked[0], view)).toEqual({ sound: 'alert', haptic: [40] });
        expect(feltBy(1, asked[0], view)).toEqual(NOTHING);
    });

    it('sets off no play sound, burst or streak for an undo, even of a play that cleared its pile', () => {
        const { played, undone, view } = playAndUndo();
        const movesOf = (events) => events.filter((event) => event.type === 'cardMoved');
        expect(clearedPiles(played)).toEqual([1]);
        for (const move of movesOf(played)) {
            expect(feltBy(2, move, view).sound).toBe('flick');
        }

        // The ten cards of the pile and the one played.
        expect(movesOf(undone)).toHaveLength(11);
        for (const move of movesOf(undone)) {
            expect(feltBy(2, move, view)).toEqual(NOTHING);
        }
        expect(isBigMoment(undone)).toBe(false);
        expect(splitAtClears(undone)).toEqual([undone]);
        const run = { seat: 1, count: 3 };
        expect(stockRunAfter(run, undone)).toBe(run);
    });

    it('chimes for your turn, and not for an answer to give in somebody else\'s', () => {
        // The shell sends the event to anyone who has just got moves to make.
        const view = { turn: { playerId: 1 } };
        expect(feltBy(1, { type: 'turnStarted', playerId: 1 }, view)).toEqual({ sound: 'chime', haptic: [20, 40, 20] });
        expect(feltBy(2, { type: 'turnStarted', playerId: 2 }, view)).toEqual(NOTHING);
    });

    it('still chimes for a turn that starts before its player has answered', () => {
        // They had moves already, so the shell sends nothing: this is the game's own event.
        const runtime = matchWith({ hand: ['PLUS_2', 'NUMBER_9'], piles: [3, 0, 0, 0] });
        runtime.dispatch({ ...playOf(runtime, 1, 'PLUS_2', 1).command, playerId: 1 });
        runtime.dispatch({ type: 'askUndo', playerId: 1 });
        const discard = runtime.legalMoves(1).find((move) => move.command.type === 'discard');
        const { events } = runtime.dispatch(discard.command);
        const started = events.find((event) => event.type === 'turnStarted');
        expect(feltBy(2, started, runtime.view(2)).sound).toBe('chime');
        expect(feltBy(1, started, runtime.view(1))).toBeNull();
    });
});

// A whole match takes a few seconds, close to vitest's 5 s limit on a busy machine.
const WHOLE_MATCH_TIMEOUT_MS = 30_000;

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

        const deck = { ...playSkip.defaultOptions.deck, PLUS_OR_MINUS_2: 40 };
        const runtime = GameRuntime.create(playSkip, { players: [1, 2], options: { stockSize: 3, stepCards: true, deck }, seed: 'ui-test' });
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
        const operationsPlayed = new Set();
        while (!runtime.outcome() && commands < 400) {
            const moves = wireMoves(runtime, seat);
            // A ± is played as a − and as a + by turns.
            const skipped = commands % 2 === 0 ? 'PLUS' : 'MINUS';
            // Prefer building (the race moves on), then end the turn, then discard.
            const move = moves.find((candidate) => candidate.command.type === 'playCard' && candidate.command.operation !== skipped)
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
            operationsPlayed.add(move.command.operation);
            seat = runtime.view(1).turn.playerId;
            rerender(tableFor(seat, result.events, commands));
            await letFlightsLand();
        }

        expect(runtime.outcome()).not.toBeNull();
        expect([...typesPlayed]).toEqual(expect.arrayContaining(['discard', 'playCard']));
        expect([...operationsPlayed]).toEqual(expect.arrayContaining([undefined, 'MINUS', 'PLUS']));
        expect(container.querySelector('.pc-outcome')).not.toBeNull();
    }, WHOLE_MATCH_TIMEOUT_MS);
});

/** The button for the move's place: a pile or, for a ±, the half of it for this way to play it. */
function placeButton(container, { command, targets }) {
    const [{ zoneId }] = targets;
    const place = command.operation ? `${zoneId}:${command.operation}` : zoneId;
    return container.querySelector(`button[data-targetable][data-drop-key="${place}"]`);
}

/** Taps the move's card, then the place it goes (or End turn), the way a player would. */
function selectAndTarget(container, move, view) {
    if (move.source) {
        fireEvent.click(sourceButton(container, move.source, view));
    }
    if (move.targets.length > 0) {
        fireEvent.click(placeButton(container, move));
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
    await dragCard(sourceButton(container, move.source, view), () => placeButton(container, move));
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
