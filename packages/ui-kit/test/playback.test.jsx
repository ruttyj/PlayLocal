import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import {
    enqueueSteps,
    finishStep,
    hiddenCardIds,
    initialPlayback,
    isIdle,
    landStep,
    resume,
    shownRecord,
    skipToEnd,
    startNextStep,
} from '../src/motion/playback.js';
import { usePlaybackQueue } from '../src/motion/usePlaybackQueue.js';

const before = new Map([[1, { playerId: 1, score: 3 }], [2, { playerId: 2, score: 0 }]]);

function play(state) {
    return finishStep(landStep(startNextStep(state)));
}

describe('playback queue (pure)', () => {
    it('hides arriving cards until their step lands', () => {
        let state = enqueueSteps(initialPlayback(), [{ arrivingCardIds: [7] }, { arrivingCardIds: [8] }], { commandCount: 4 });
        expect([...hiddenCardIds(state)]).toEqual([7, 8]);

        state = landStep(startNextStep(state));
        expect([...hiddenCardIds(state)]).toEqual([8]);
        expect(isIdle(state)).toBe(false);
    });

    it('holds a record until its last step, patching it on the beat', () => {
        const steps = [{ holds: [1] }, { holds: [1], patch: { 1: { status: 'busted' } } }];
        let state = enqueueSteps(initialPlayback(), steps, { previousRecords: before });
        const live = { playerId: 1, score: 0, status: 'busted' };

        expect(shownRecord(state, 1, live)).toEqual({ playerId: 1, score: 3 });
        state = play(state);
        state = startNextStep(state);
        expect(shownRecord(state, 1, live)).toEqual({ playerId: 1, score: 3, status: 'busted' });
        state = finishStep(landStep(state));
        expect(shownRecord(state, 1, live)).toBe(live);
        expect(shownRecord(state, 2, 'live 2')).toBe('live 2');
    });

    it('pauses after a step with a pause until resumed', () => {
        let state = enqueueSteps(initialPlayback(), [{ pause: 'summary' }, {}]);
        state = play(state);
        expect(state.pausedOn).toBe('summary');
        expect(startNextStep(state).current).toBeNull();

        state = startNextStep(resume(state));
        expect(state.current).not.toBeNull();
    });

    it('skips to the end past the backlog, keeping the latest pause', () => {
        const steps = [{ pause: 'round 1' }, { arrivingCardIds: [1] }, { pause: 'round 2' }, {}];
        const state = enqueueSteps(initialPlayback(), steps, { maxBacklog: 3, commandCount: 9 });
        expect(isIdle(state)).toBe(true);
        expect(state.pausedOn).toBe('round 2');
        expect(state.commandCount).toBe(9);
        expect(hiddenCardIds(skipToEnd(state)).size).toBe(0);
    });
});

// --- The hook -----------------------------------------------------------------------

function Table({ match, onPlayedThrough }) {
    const playback = usePlaybackQueue(match, {
        planSteps: (update) => update.events.map((event) => ({ name: event.type, arrivingCardIds: event.cardId ? [event.cardId] : [] })),
        holdFor: () => 500,
        reduced: false,
        onPlayedThrough,
    });
    return (
        <div>
            <span data-testid="current">{playback.current?.name ?? 'none'}</span>
            <span data-testid="hidden">{[...playback.hidden].join(',')}</span>
        </div>
    );
}

function update(commandCount, events) {
    return { matchId: 'm1', commandCount, events, view: {} };
}

describe('usePlaybackQueue', () => {
    it('plays each new update one step at a time and reports when it has caught up', () => {
        vi.useFakeTimers();
        try {
            const onPlayedThrough = vi.fn();
            const { rerender } = render(<Table match={update(3, [])} onPlayedThrough={onPlayedThrough} />);
            expect(onPlayedThrough).toHaveBeenLastCalledWith(3);

            rerender(<Table match={update(4, [{ type: 'draw', cardId: 21 }, { type: 'bust' }])} onPlayedThrough={onPlayedThrough} />);
            expect(screen.getByTestId('current')).toHaveTextContent('draw');
            expect(screen.getByTestId('hidden')).toHaveTextContent('21');
            expect(onPlayedThrough).not.toHaveBeenCalledWith(4);

            act(() => {
                vi.advanceTimersByTime(400);
            });
            expect(screen.getByTestId('hidden')).toHaveTextContent('');
            act(() => {
                vi.advanceTimersByTime(200);
            });
            expect(screen.getByTestId('current')).toHaveTextContent('bust');
            act(() => {
                vi.advanceTimersByTime(600);
            });
            expect(screen.getByTestId('current')).toHaveTextContent('none');
            expect(onPlayedThrough).toHaveBeenLastCalledWith(4);
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not replay an update delivered again', () => {
        const first = update(5, [{ type: 'draw', cardId: 2 }]);
        const { rerender } = render(<Table match={first} />);
        rerender(<Table match={{ ...first }} />);
        expect(screen.getByTestId('current')).toHaveTextContent('none');
    });
});
