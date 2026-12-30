import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReloadButton } from '@/components/ReloadButton.jsx';

afterEach(() => vi.unstubAllGlobals());

it('reloads the page', () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    render(<ReloadButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Reload game' }));
    expect(reload).toHaveBeenCalledTimes(1);
});
