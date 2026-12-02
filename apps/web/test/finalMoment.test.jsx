import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { ROOM_STATUS } from '@play/protocol';
import { FINAL_MOMENT_CAP_MS, hasPlayedFinalUpdate, useFinalMoment } from '../src/match/useFinalMoment.js';

const playing = { matchId: 'm1', commandCount: 40, outcome: null };
const finalUpdate = { matchId: 'm1', commandCount: 41, outcome: { winners: [2] } };

function renderFinalMoment(status, match) {
    return renderHook(({ status: roomStatus, match: update }) => useFinalMoment(roomStatus, update), {
        initialProps: { status, match },
    });
}

describe('the final moment before the results', () => {
    it('keeps the table up when the match ends, until the table has played the final update', () => {
        const { result, rerender } = renderFinalMoment(ROOM_STATUS.PLAYING, playing);
        expect(result.current.isShowingFinalMoment).toBe(false);

        // The room's status arrives first, then the update that ended the match.
        rerender({ status: ROOM_STATUS.FINISHED, match: playing });
        expect(result.current.isShowingFinalMoment).toBe(true);
        rerender({ status: ROOM_STATUS.FINISHED, match: finalUpdate });
        act(() => {
            result.current.onPlayedThrough(40);
        });
        expect(result.current.isShowingFinalMoment).toBe(true);

        act(() => {
            result.current.onPlayedThrough(41);
        });
        expect(result.current.isShowingFinalMoment).toBe(false);
    });

    it('gives up waiting after the cap', () => {
        vi.useFakeTimers();
        try {
            const { result, rerender } = renderFinalMoment(ROOM_STATUS.PLAYING, playing);
            rerender({ status: ROOM_STATUS.FINISHED, match: finalUpdate });
            expect(result.current.isShowingFinalMoment).toBe(true);
            act(() => {
                vi.advanceTimersByTime(FINAL_MOMENT_CAP_MS);
            });
            expect(result.current.isShowingFinalMoment).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it('goes straight to the results for a room that was already finished', () => {
        const { result } = renderFinalMoment(ROOM_STATUS.FINISHED, finalUpdate);
        expect(result.current.isShowingFinalMoment).toBe(false);
    });

    it('only counts the final update of the same match', () => {
        expect(hasPlayedFinalUpdate(finalUpdate, { matchId: 'm1', commandCount: 41 })).toBe(true);
        expect(hasPlayedFinalUpdate(finalUpdate, { matchId: 'm0', commandCount: 90 })).toBe(false);
        expect(hasPlayedFinalUpdate(playing, { matchId: 'm1', commandCount: 40 })).toBe(false);
    });
});
