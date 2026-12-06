// Drags a card the way a pointer would: press on it, move past the drag threshold, release.
// jsdom lays nothing out, so what is "under the pointer" at each step is whatever findTarget()
// returns then. It is first asked on the move that picks the card up, before the table redraws
// with the places glowing, so it may find nothing then; the release asks again.
import { act, fireEvent } from '@testing-library/react';

/**
 * card: the card element (or anything inside the draggable slot); findTarget: () => the element
 * the card is released over, or null for empty table.
 */
export async function dragCard(card, findTarget) {
    const handle = card.closest('[data-draggable]');
    if (!handle) {
        throw new Error('The card cannot be dragged');
    }

    const original = document.elementFromPoint;
    document.elementFromPoint = () => findTarget();
    try {
        await act(async () => {
            fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 100, clientY: 400 });
        });
        await act(async () => {
            fireEvent.pointerMove(window, { pointerId: 1, clientX: 120, clientY: 200 });
        });
        await act(async () => {
            fireEvent.pointerUp(window, { pointerId: 1, clientX: 120, clientY: 200 });
        });
    } finally {
        document.elementFromPoint = original;
    }
}
