// A toast's button works while a sheet is open, as for the undo of a deleted deck.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Toaster, toast } from 'sonner';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Sheet } from '@play/ui-kit';
import { useToastsOverSheets } from '@/App.jsx';

beforeEach(() => {
    // jsdom can't; a toast captures the pointer that taps it.
    Element.prototype.setPointerCapture = vi.fn();
});

afterEach(() => {
    toast.dismiss();
});

function tap(element) {
    fireEvent.pointerDown(element);
    fireEvent.click(element);
}

function Page({ onOpenChange }) {
    useToastsOverSheets();
    return (
        <>
            <button type="button">Outside</button>
            <Toaster />
            <Sheet open title="Decks" onOpenChange={onOpenChange}>
                <button type="button">Delete</button>
            </Sheet>
        </>
    );
}

it('leaves the sheet open for a tap on a toast, and the focus on it', async () => {
    const onOpenChange = vi.fn();
    const onUndo = vi.fn();
    render(<Page onOpenChange={onOpenChange} />);
    const inSheet = screen.getByText('Delete');
    await waitFor(() => expect(inSheet).toHaveFocus());
    toast('Deleted a deck', { action: { label: 'Undo', onClick: onUndo } });
    const undo = await screen.findByText('Undo');

    undo.focus();
    // As a browser sends it: jsdom's own doesn't say where the focus goes.
    fireEvent.focusOut(inSheet, { relatedTarget: undo });
    expect(undo).toHaveFocus();
    tap(undo);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();

    // The rest of the page still can't take the focus, and closes the sheet.
    screen.getByText('Outside').focus();
    expect(inSheet).toHaveFocus();
    tap(screen.getByText('Outside'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
});
