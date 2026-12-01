import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Card } from '../src/components/Card.jsx';
import { Hand } from '../src/components/Hand.jsx';
import { Pile } from '../src/components/Pile.jsx';
import { Seat } from '../src/components/Seat.jsx';
import { Sheet } from '../src/components/Sheet.jsx';
import { Zone } from '../src/components/Zone.jsx';
import { updateFeedbackSettings, getFeedbackSettings } from '../src/feedback/settings.js';

const property = { tone: '#c8372d', band: 'Old Town', value: 3, title: 'Lantern Row', ladder: [[1, 2], [2, 3]] };

describe('Card', () => {
    it('draws a face from data', () => {
        const { container } = render(<Card face={property} size="lg" />);
        const card = screen.getByRole('img', { name: 'Old Town, Lantern Row' });
        expect(card).toHaveAttribute('data-size', 'lg');
        expect(card).toHaveStyle({ '--set': '#c8372d' });
        expect(screen.getByText('Lantern Row')).toBeInTheDocument();
        expect(container.querySelector('.pk-coin')).toHaveTextContent('3');
    });

    it('draws the back for a null face', () => {
        render(<Card face={null} />);
        expect(screen.getByRole('img', { name: 'Face-down card' })).toHaveClass('pk-card--back');
    });

    it('is a button with states when tappable', () => {
        const onTap = vi.fn();
        render(<Card face={{ tone: '#159c90', big: '7' }} selected targetable onTap={onTap} />);
        const card = screen.getByRole('button', { name: '7' });
        expect(card).toHaveAttribute('aria-pressed', 'true');
        expect(card).toHaveAttribute('data-selected');
        expect(card).toHaveAttribute('data-targetable');
        fireEvent.click(card);
        expect(onTap).toHaveBeenCalledTimes(1);
    });

    it('does not fire when disabled', () => {
        const onTap = vi.fn();
        render(<Card face={{ tone: '#159c90', big: '7' }} disabled onTap={onTap} />);
        fireEvent.click(screen.getByRole('button'));
        expect(onTap).not.toHaveBeenCalled();
    });
});

describe('Hand', () => {
    function SelectableHand() {
        const [selected, setSelected] = useState(null);
        const cards = [
            { id: 1, face: { tone: '#159c90', big: '1' } },
            { id: 2, face: { tone: '#159c90', big: '2' } },
        ];
        return <Hand cards={cards} selected={selected} onSelect={(id) => setSelected(selected === id ? null : id)} />;
    }

    it('selects and deselects a card on tap', () => {
        render(<SelectableHand />);
        const two = screen.getByRole('button', { name: '2' });
        fireEvent.click(two);
        expect(two).toHaveAttribute('aria-pressed', 'true');
        fireEvent.click(two);
        expect(two).toHaveAttribute('aria-pressed', 'false');
    });

    it('is read-only without onSelect', () => {
        render(<Hand cards={[{ id: 1, face: null }]} />);
        expect(screen.queryByRole('button')).toBeNull();
    });
});

describe('Pile and Zone', () => {
    it('shows the top card and a count', () => {
        render(<Pile top={null} count={12} label="Deck" />);
        expect(screen.getByText('12')).toBeInTheDocument();
        expect(screen.getByText('Deck')).toBeInTheDocument();
    });

    it('shows an empty slot that can be targeted', () => {
        const onTap = vi.fn();
        render(<Pile count={0} label="Build 1" targetable onTap={onTap} />);
        fireEvent.click(screen.getByRole('button', { name: 'Build 1, empty' }));
        expect(onTap).toHaveBeenCalled();
    });

    it('a targetable zone takes taps and Enter', () => {
        const onTap = vi.fn();
        render(<Zone label="Bank" targetable onTap={onTap} />);
        const zone = screen.getByRole('button', { name: 'Send to Bank' });
        fireEvent.click(zone);
        fireEvent.keyDown(zone, { key: 'Enter' });
        expect(onTap).toHaveBeenCalledTimes(2);
    });
});

describe('Seat', () => {
    it('describes the player', () => {
        render(<Seat playerId="p1" name="Mia" color="#5b6bff" ready host isMe />);
        expect(screen.getByRole('group', { name: 'Mia (you), host, ready' })).toBeInTheDocument();
        expect(screen.getByText('You')).toBeInTheDocument();
    });
});

describe('Sheet', () => {
    it('renders its title and content when open and closes from Escape', () => {
        updateFeedbackSettings({ motion: 'reduced' });
        const onOpenChange = vi.fn();
        render(
            <Sheet open title="Invite friends" onOpenChange={onOpenChange}>
                <p>Share this</p>
            </Sheet>,
        );
        expect(screen.getByRole('dialog', { name: 'Invite friends' })).toBeInTheDocument();
        expect(screen.getByText('Share this')).toBeInTheDocument();
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it('stays open on Escape when not dismissible', () => {
        const onOpenChange = vi.fn();
        render(
            <Sheet open dismissible={false} title="Choose a name" onOpenChange={onOpenChange}>
                <input aria-label="Name" />
            </Sheet>,
        );
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        expect(onOpenChange).not.toHaveBeenCalled();
    });
});

describe('feedback settings', () => {
    it('ignores invalid values', () => {
        updateFeedbackSettings({ volume: 7, motion: 'wild', muted: true });
        const settings = getFeedbackSettings();
        expect(settings.muted).toBe(true);
        expect(settings.volume).toBe(0.7);
        expect(settings.motion).not.toBe('wild');
    });
});
