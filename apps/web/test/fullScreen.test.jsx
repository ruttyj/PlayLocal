import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FullScreenButton } from '@/components/FullScreenButton.jsx';

/** The browser going into or out of full screen, by the button or not. */
function changeTo(element) {
    document.fullscreenElement = element;
    fireEvent(document, new Event('fullscreenchange'));
}

describe('FullScreenButton', () => {
    beforeEach(() => {
        document.fullscreenEnabled = true;
        document.fullscreenElement = null;
        document.documentElement.requestFullscreen = vi.fn(async () => changeTo(document.documentElement));
        document.exitFullscreen = vi.fn(async () => changeTo(null));
    });

    afterEach(() => {
        delete document.fullscreenEnabled;
        delete document.fullscreenElement;
        delete document.documentElement.requestFullscreen;
        delete document.exitFullscreen;
    });

    const tap = (name) => act(async () => fireEvent.click(screen.getByRole('button', { name })));

    it('is not there when the browser has no full screen', () => {
        document.fullscreenEnabled = false;
        const { container } = render(<FullScreenButton />);
        expect(container).toBeEmptyDOMElement();
    });

    it('fills the screen with the whole page, and leaves again', async () => {
        render(<FullScreenButton />);
        await tap('Full screen');
        expect(document.documentElement.requestFullscreen).toHaveBeenCalledTimes(1);
        await tap('Exit full screen');
        expect(document.exitFullscreen).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('button', { name: 'Full screen' })).toBeInTheDocument();
    });

    it('follows Esc and the back gesture', async () => {
        render(<FullScreenButton />);
        await tap('Full screen');
        act(() => changeTo(null));
        expect(screen.getByRole('button', { name: 'Full screen' })).toBeInTheDocument();
    });

    it('stays as it is when the browser refuses', async () => {
        document.documentElement.requestFullscreen.mockRejectedValue(new TypeError('no'));
        render(<FullScreenButton />);
        await tap('Full screen');
        expect(screen.getByRole('button', { name: 'Full screen' })).toBeInTheDocument();
    });
});
