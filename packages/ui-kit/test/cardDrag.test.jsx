import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Card } from '../src/components/Card.jsx';
import { DragGhost, dropTargetProps, useCardDrag } from '../src/interaction/cardDrag.jsx';

// --- Harness ------------------------------------------------------------------------------

/** One draggable card, a glowing place, a place that doesn't glow, and the ghost. */
function DragTable({ onPickUp, onDrop, onTap }) {
    const drag = useCardDrag({ onPickUp, onDrop });
    return (
        <div>
            <div {...drag.handleProps(7)}>
                <Card face={{ tone: '#fff', title: 'Seven' }} onTap={onTap} />
            </div>
            <button type="button" data-targetable="" {...dropTargetProps('pile:1')}>
                Glowing pile
            </button>
            <button type="button" {...dropTargetProps('pile:2')}>
                Dark pile
            </button>
            <DragGhost drag={drag} renderCard={(id, style) => <Card face={{ tone: '#fff', title: `Ghost ${id}` }} style={style} />} />
        </div>
    );
}

function renderTable() {
    const handlers = { onPickUp: vi.fn(), onDrop: vi.fn(), onTap: vi.fn() };
    render(<DragTable {...handlers} />);
    return handlers;
}

/** Points "under the pointer" at whatever pointedAt() returns, for the rest of the test. */
function pointAt(pointedAt) {
    const original = document.elementFromPoint;
    document.elementFromPoint = () => pointedAt();
    onTestFinished(() => {
        document.elementFromPoint = original;
    });
}

function press(x = 0, y = 0) {
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Seven' }), { button: 0, pointerId: 1, clientX: x, clientY: y });
}

function moveTo(x, y) {
    fireEvent.pointerMove(window, { pointerId: 1, clientX: x, clientY: y });
}

function release(x, y) {
    fireEvent.pointerUp(window, { pointerId: 1, clientX: x, clientY: y });
}

// --- Tests --------------------------------------------------------------------------------

describe('useCardDrag', () => {
    it('picks the card up past the threshold, shows the ghost, and drops it on the glowing place', () => {
        const glowing = () => screen.getByRole('button', { name: 'Glowing pile' });
        pointAt(glowing);
        const handlers = renderTable();

        act(() => press());
        act(() => moveTo(3, 3));
        expect(handlers.onPickUp).not.toHaveBeenCalled();

        act(() => moveTo(40, -60));
        expect(handlers.onPickUp).toHaveBeenCalledWith(7);
        expect(screen.getByRole('button', { name: 'Seven' }).parentElement).toHaveAttribute('data-dragging');
        expect(document.querySelector('.pk-drag-ghost')).toHaveTextContent('Ghost 7');
        expect(glowing()).toHaveAttribute('data-drop-hover');

        act(() => release(40, -60));
        expect(handlers.onDrop).toHaveBeenCalledWith('pile:1', 7);
        expect(glowing()).not.toHaveAttribute('data-drop-hover');
        expect(document.querySelector('.pk-drag-ghost')).toBeNull();
    });

    it('drops with null over a place that does not glow, and swallows the click after the drag', () => {
        pointAt(() => screen.getByRole('button', { name: 'Dark pile' }));
        const handlers = renderTable();

        act(() => press());
        act(() => moveTo(40, -60));
        act(() => release(40, -60));
        fireEvent.click(screen.getByRole('button', { name: 'Seven' }));

        expect(handlers.onDrop).toHaveBeenCalledWith(null, 7);
        expect(handlers.onTap).not.toHaveBeenCalled();
    });

    it('leaves a press that never travels as a plain tap', () => {
        pointAt(() => null);
        const handlers = renderTable();

        act(() => press());
        act(() => moveTo(2, 2));
        act(() => release(2, 2));
        fireEvent.click(screen.getByRole('button', { name: 'Seven' }));

        expect(handlers.onPickUp).not.toHaveBeenCalled();
        expect(handlers.onDrop).not.toHaveBeenCalled();
        expect(handlers.onTap).toHaveBeenCalledTimes(1);
    });

    it('cancels on Escape, dropping nowhere', () => {
        pointAt(() => screen.getByRole('button', { name: 'Glowing pile' }));
        const handlers = renderTable();

        act(() => press());
        act(() => moveTo(40, -60));
        act(() => {
            fireEvent.keyDown(window, { key: 'Escape' });
        });
        act(() => release(40, -60));

        expect(handlers.onDrop).toHaveBeenCalledTimes(1);
        expect(handlers.onDrop).toHaveBeenCalledWith(null, 7);
        expect(document.querySelector('.pk-drag-ghost')).toBeNull();
    });
});
