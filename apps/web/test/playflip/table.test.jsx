import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Table } from '../../src/games/playflip/index.jsx';
import { describeDraw, describeStep } from '../../src/games/playflip/moments.js';
import { planSteps } from '../../src/games/playflip/playback.js';
import { PLAYERS, DEFINITIONS, chooseMoves, hitStayMoves, makeView, moved, viewPlayer } from './fixtures.js';

function makeMatch({ view, legalMoves = [], events = [], seat = 1, commandCount = 3 }) {
    return { matchId: 'm1', gameId: 'playflip', seat, events, view, legalActions: [], legalMoves, outcome: null, commandCount };
}

describe('PlayFlip table', () => {
    it('sends the legal Hit and Stay moves', async () => {
        const sendCommand = vi.fn(async () => {});
        const view = makeView({ lines: { 1: [[10, 'NUMBER_7']], 2: [[20, 'NUMBER_9']] }, players: [viewPlayer(1, { roundScore: 7 }), viewPlayer(2), viewPlayer(3)] });
        render(<Table match={makeMatch({ view, legalMoves: hitStayMoves(1) })} players={PLAYERS} sendCommand={sendCommand} readOnly={false} />);

        // Both buttons are disabled while a move is on its way, so let each send settle.
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Hit' }));
        });
        expect(sendCommand).toHaveBeenLastCalledWith({ type: 'hit' });

        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: /Stay/ }));
        });
        expect(sendCommand).toHaveBeenLastCalledWith({ type: 'stay' });
        expect(screen.getByRole('button', { name: /Stay/ })).toHaveTextContent('bank 7');
    });

    it('waits without buttons when it is someone else’s turn', () => {
        const view = makeView({ round: { turnPlayerId: 2 } });
        render(<Table match={makeMatch({ view })} players={PLAYERS} sendCommand={vi.fn()} readOnly={false} />);
        expect(screen.queryByRole('button', { name: 'Hit' })).toBeNull();
        expect(screen.getByRole('status')).toHaveTextContent("Jo's turn");
    });

    it('picks a Lock In target by tapping its line, then confirms', () => {
        const sendCommand = vi.fn(async () => {});
        const view = makeView({
            phase: 'choosing',
            lines: { 1: [[44, 'LOCK_IN']] },
            choice: { kind: 'lockIn', chooserId: 1, cardId: 44, requestId: 7, options: [1, 3] },
        });
        render(<Table match={makeMatch({ view, legalMoves: chooseMoves(1, 44, [1, 3]) })} players={PLAYERS} sendCommand={sendCommand} readOnly={false} />);

        const confirm = screen.getByRole('button', { name: 'Pick a player' });
        expect(confirm).toBeDisabled();

        fireEvent.click(screen.getByRole('button', { name: /^Raf:.*Pick$/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Lock In Raf' }));
        expect(sendCommand).toHaveBeenCalledWith({ type: 'chooseTarget', requestId: 7, targetPlayerId: 3 });
    });

    it('pulses the lines you can pick until you pick one', () => {
        const view = makeView({
            phase: 'choosing',
            lines: { 1: [[44, 'LOCK_IN']] },
            choice: { kind: 'lockIn', chooserId: 1, cardId: 44, requestId: 7, options: [1, 3] },
        });
        render(<Table match={makeMatch({ view, legalMoves: chooseMoves(1, 44, [1, 3]) })} players={PLAYERS} sendCommand={vi.fn()} readOnly={false} />);

        const raf = screen.getByRole('button', { name: /^Raf:.*Pick$/ });
        const pulsing = document.querySelectorAll('.pf-line[data-pulsing]');
        expect(pulsing).toHaveLength(2);
        expect(raf).toHaveAttribute('data-pulsing');

        fireEvent.click(raf);
        expect(document.querySelectorAll('.pf-line[data-pulsing]')).toHaveLength(0);
        expect(raf).toHaveAttribute('data-picked');
    });

    it('does not offer a player the moves leave out', () => {
        const view = makeView({ phase: 'choosing', lines: { 1: [[44, 'LOCK_IN']] }, choice: { kind: 'lockIn', chooserId: 1, cardId: 44 } });
        render(<Table match={makeMatch({ view, legalMoves: chooseMoves(1, 44, [1, 3]) })} players={PLAYERS} sendCommand={vi.fn()} readOnly={false} />);
        expect(screen.queryByRole('button', { name: /^Jo:.*Pick$/ })).toBeNull();
    });

    it('holds a drawn card back until its beat has played', () => {
        vi.useFakeTimers();
        try {
            const before = makeView({ lines: { 2: [[20, 'NUMBER_9']] }, round: { turnPlayerId: 2 } });
            const after = makeView({ lines: { 2: [[20, 'NUMBER_9'], [21, 'NUMBER_3']] }, round: { turnPlayerId: 3 } });
            const { rerender } = render(<Table match={makeMatch({ view: before })} players={PLAYERS} sendCommand={vi.fn()} readOnly={false} />);
            const update = makeMatch({ view: after, events: [moved(21, 'deck', 'line:2')], commandCount: 4 });
            rerender(<Table match={update} players={PLAYERS} sendCommand={vi.fn()} readOnly={false} />);

            expect(screen.queryByRole('img', { name: '3' })).toBeNull();
            act(() => {
                vi.advanceTimersByTime(1000);
            });
            expect(screen.getByRole('img', { name: '3' })).toBeInTheDocument();

            // The same update delivered again is not replayed: the card stays put.
            rerender(<Table match={{ ...update }} players={PLAYERS} sendCommand={vi.fn()} readOnly={false} />);
            expect(screen.getByRole('img', { name: '3' })).toBeInTheDocument();
        } finally {
            vi.useRealTimers();
        }
    });

    it('plays the last beats of the match before telling the shell it is done', () => {
        vi.useFakeTimers();
        try {
            const onPlayedThrough = vi.fn();
            const before = makeView({ lines: { 2: [[20, 'NUMBER_9']] }, round: { turnPlayerId: 2 } });
            const after = makeView({ phase: null, winners: [3], players: [viewPlayer(1), viewPlayer(2), viewPlayer(3, { total: 205 })] });
            const events = [
                moved(21, 'deck', 'line:2'),
                { type: 'playerBusted', playerId: 2, cardId: 21 },
                moved(20, 'line:2', 'discard'),
                moved(21, 'line:2', 'discard'),
                { type: 'roundScored', round: 6, scores: { 1: 0, 2: 0, 3: 30 }, totals: { 1: 0, 2: 0, 3: 205 }, statuses: {}, luckySevenBy: null },
                { type: 'matchOver', winners: [3], totals: { 1: 0, 2: 0, 3: 205 } },
            ];
            const props = { players: PLAYERS, sendCommand: vi.fn(), readOnly: false, onPlayedThrough };
            const { rerender } = render(<Table match={makeMatch({ view: before })} {...props} />);
            rerender(<Table match={makeMatch({ view: after, events, commandCount: 4 })} {...props} />);

            // Still the live table, playing Jo's bust, with the final round's lines on show.
            expect(screen.getByText(/^Jo busted/)).toBeInTheDocument();
            expect(onPlayedThrough).not.toHaveBeenCalledWith(4);
            // Each beat's timer is set once the previous beat has rendered, so step through.
            for (let tick = 0; tick < 10; tick += 1) {
                act(() => {
                    vi.advanceTimersByTime(400);
                });
            }
            expect(onPlayedThrough).toHaveBeenLastCalledWith(4);
        } finally {
            vi.useRealTimers();
        }
    });

    it('draws the final table from the last round', () => {
        const view = makeView({ phase: null, winners: [3], players: [viewPlayer(1, { total: 40 }), viewPlayer(2, { total: 12 }), viewPlayer(3, { total: 205 })] });
        const events = [
            { type: 'roundScored', round: 6, scores: { 1: 0, 2: 12, 3: 30 }, totals: { 1: 40, 2: 12, 3: 205 } },
            { type: 'matchOver', winners: [3], totals: { 1: 40, 2: 12, 3: 205 } },
        ];
        render(<Table match={makeMatch({ view, events })} players={PLAYERS} sendCommand={vi.fn()} readOnly />);
        expect(screen.getByText('Round 6')).toBeInTheDocument();
        expect(screen.getByText('Winner')).toBeInTheDocument();
        expect(screen.getByText('205')).toBeInTheDocument();
    });
});

describe('describeStep', () => {
    const context = {
        nameOf: (playerId) => ({ 1: 'Mia', 2: 'Jo', 3: 'Raf' })[playerId],
        viewerId: 1,
        cardKeys: new Map([[5, 'NUMBER_9']]),
        definitions: DEFINITIONS,
        luckySevenBonus: 15,
    };

    it('makes your own bust a full-screen moment', () => {
        const [step] = planSteps([moved(5, 'deck', 'line:1'), { type: 'playerBusted', playerId: 1, cardId: 5 }]);
        expect(describeStep(step, context)).toMatchObject({ text: 'You busted on a 9', cinema: 'bust', line: { playerId: 1, effect: 'bust' } });
    });

    it('keeps another player’s bust on their line', () => {
        const [step] = planSteps([moved(5, 'deck', 'line:2'), { type: 'playerBusted', playerId: 2, cardId: 5 }]);
        expect(describeStep(step, context)).toMatchObject({ text: 'Jo busted on a 9', cinema: undefined });
    });

    it('names who played a Lock In on whom', () => {
        const [step] = planSteps([{ type: 'playerLockedIn', playerId: 1, byPlayerId: 3, cardId: 9 }]);
        expect(describeStep(step, context).text).toBe('Raf locked in you');
    });

    it('celebrates a Lucky Seven for everyone', () => {
        const [step] = planSteps([moved(6, 'deck', 'line:2'), { type: 'luckySeven', playerId: 2 }]);
        expect(describeStep(step, context)).toMatchObject({ text: 'Lucky Seven! Jo +15', cinema: 'lucky' });
    });

    it('counts the cards of a Triple Draw', () => {
        const steps = planSteps([{ type: 'tripleDrawStarted', playerId: 2, byPlayerId: 2, cardId: 9 }, moved(6, 'deck', 'line:2')]);
        expect(describeStep(steps[0], context).text).toBe('Jo took a Triple Draw');
        expect(describeStep(steps[1], context).text).toBe('Triple Draw · Jo · card 1 of 3');
    });
});

describe('describeDraw', () => {
    const context = {
        nameOf: (playerId) => ({ 1: 'Mia', 2: 'Jo', 3: 'Raf' })[playerId],
        viewerId: 1,
        cardKeys: new Map([[5, 'NUMBER_9']]),
        definitions: DEFINITIONS,
        luckySevenBonus: 15,
    };

    it('shows the card you drew', () => {
        const [mine] = planSteps([moved(5, 'deck', 'line:1')]);
        expect(describeDraw(mine, context)).toEqual({ cardId: 5, cardKey: 'NUMBER_9', outcome: null, caption: 'You drew' });
    });

    it("leaves other players' draws to their flight", () => {
        const [theirs] = planSteps([moved(5, 'deck', 'line:3')]);
        const [theirBust] = planSteps([moved(5, 'deck', 'line:2'), { type: 'playerBusted', playerId: 2, cardId: 5 }]);
        expect(describeDraw(theirs, context)).toBeNull();
        expect(describeDraw(theirBust, context)).toBeNull();
    });

    it('plays a bust on the card that caused it', () => {
        const [step] = planSteps([moved(5, 'deck', 'line:1'), { type: 'playerBusted', playerId: 1, cardId: 5 }]);
        expect(describeDraw(step, context)).toMatchObject({ outcome: 'bust', caption: 'You busted!' });
    });

    it('plays a Lucky Seven with its bonus', () => {
        const [step] = planSteps([moved(5, 'deck', 'line:1'), { type: 'luckySeven', playerId: 1 }]);
        expect(describeDraw(step, context)).toMatchObject({ outcome: 'lucky', caption: 'Lucky Seven! +15' });
    });

    it('leaves the deal and unknown cards alone', () => {
        const steps = planSteps([{ type: 'roundStarted', round: 1, dealerId: 1 }, moved(5, 'deck', 'line:1')]);
        const [unknown] = planSteps([moved(99, 'deck', 'line:1')]);
        expect(describeDraw(steps[1], context)).toBeNull();
        expect(describeDraw(unknown, context)).toBeNull();
        expect(describeDraw(null, context)).toBeNull();
    });
});
