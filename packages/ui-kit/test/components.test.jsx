import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CardRow } from '../src/components/CardRow.jsx';
import { GameTheme } from '../src/components/GameTheme.jsx';
import { FullScreenMoment, MomentBanner } from '../src/components/Moments.jsx';
import { TurnTimerRing } from '../src/components/TurnTimerRing.jsx';
import { ZoneTransitionProvider, useZoneAnchor, useZoneTransitions } from '../src/motion/ZoneTransitions.jsx';
import { accentFor } from '../src/tokens.js';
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

    it('gives the focus back to what opened it, unless it is somewhere new', async () => {
        updateFeedbackSettings({ motion: 'reduced' });
        function Page() {
            const [isOpen, setIsOpen] = useState(false);
            return (
                <>
                    <button type="button" onClick={() => setIsOpen(true)}>Invite</button>
                    <button type="button">Elsewhere</button>
                    <Sheet open={isOpen} title="Invite friends" onOpenChange={setIsOpen}>
                        <button type="button">Copy</button>
                    </Sheet>
                </>
            );
        }
        render(<Page />);
        const opener = screen.getByRole('button', { name: 'Invite' });
        const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });

        opener.focus();
        fireEvent.click(opener);
        await waitFor(() => expect(screen.getByRole('button', { name: 'Copy' })).toHaveFocus());
        fireEvent.keyDown(document.activeElement, { key: 'Escape' });
        await waitFor(() => expect(opener).toHaveFocus());

        fireEvent.click(opener);
        await waitFor(() => expect(screen.getByRole('button', { name: 'Copy' })).toHaveFocus());
        fireEvent.keyDown(document.activeElement, { key: 'Escape' });
        elsewhere.focus();
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(elsewhere).toHaveFocus();
    });
});

describe('Sheet in a game', () => {
    it('takes the accent of the GameTheme it opens from, though it renders in a portal', () => {
        render(
            <GameTheme gameId="playflip">
                <Sheet open title="Round 3" onOpenChange={() => {}}>
                    <p>Scores</p>
                </Sheet>
            </GameTheme>,
        );
        expect(screen.getByRole('dialog')).toHaveStyle({ '--acc': accentFor('playflip') });
    });
});

describe('chosen and timer states', () => {
    it('marks a chosen card and zone', () => {
        render(
            <>
                <Card face={{ tone: '#159c90', big: '7' }} chosen onTap={() => {}} />
                <Zone label="Bank" chosen />
            </>,
        );
        expect(screen.getByRole('button', { name: '7' })).toHaveAttribute('data-chosen');
        expect(screen.getByText('Bank').parentElement).toHaveAttribute('data-chosen');
    });

    it('draws no ring when there is nothing to count down to', () => {
        render(<TurnTimerRing><span>Mia</span></TurnTimerRing>);
        expect(screen.queryByRole('timer')).toBeNull();
        expect(screen.getByText('Mia')).toBeInTheDocument();
    });
});

describe('CardRow and moments', () => {
    it('puts each card in its own slot', () => {
        const { container } = render(
            <CardRow size="sm" emptyText="No cards">
                <Card key="a" face={{ tone: '#000', big: '1' }} />
                <Card key="b" face={{ tone: '#000', big: '2' }} />
            </CardRow>,
        );
        expect(container.querySelectorAll('.pk-card-row__slot')).toHaveLength(2);
        expect(screen.queryByText('No cards')).toBeNull();
    });

    it('says so when the row is empty', () => {
        render(<CardRow size="sm" emptyText="No cards yet" />);
        expect(screen.getByText('No cards yet')).toBeInTheDocument();
    });

    it('shows a full-screen moment and its banner while they are set', () => {
        updateFeedbackSettings({ motion: 'reduced' });
        render(
            <>
                <MomentBanner moment={{ key: 1, text: 'Jo busted on a 9', tone: 'bad' }} />
                <FullScreenMoment moment={{ key: 1, title: 'Bust', detail: '0 this round', look: 'word', celebrate: true }} />
            </>,
        );
        expect(screen.getByText('Jo busted on a 9')).toBeInTheDocument();
        expect(screen.getByText('Bust').closest('.pk-moment')).toHaveAttribute('data-look', 'word');
        // No rays under reduced motion.
        expect(document.querySelector('.pk-rays')).toBeNull();
    });
});

describe('flight anchors', () => {
    const moveEvents = [{ type: 'cardMoved', cardId: 4, from: 'deck', to: 'collection:1' }];

    // Two elements may anchor collection:1; the move is played on the second render.
    function Anchors({ showFirst, showSecond, events = moveEvents }) {
        return (
            <>
                {showFirst && <AnchorBox name="first" />}
                {showSecond && <AnchorBox name="second" />}
                <Pile zoneId="deck" top={null} count={3} />
                <Mover events={events} />
            </>
        );
    }

    function AnchorBox({ name }) {
        const ref = useZoneAnchor('collection:1');
        return <div ref={ref} data-testid={name} />;
    }

    let launched = [];
    // Records how many cards are in flight on each render.
    function Mover({ events }) {
        const { inFlight } = useZoneTransitions(events, {});
        launched.push(inFlight.size);
        return null;
    }

    it('keeps a zone anchored while another element for it is still on the page', () => {
        launched = [];
        const { rerender } = render(
            <ZoneTransitionProvider>
                <Anchors showFirst showSecond events={[]} />
            </ZoneTransitionProvider>,
        );
        rerender(
            <ZoneTransitionProvider>
                <Anchors showFirst={false} showSecond />
            </ZoneTransitionProvider>,
        );
        expect(launched[launched.length - 1]).toBe(1);
    });

    it('ends a flight that never animates on a timer', () => {
        vi.useFakeTimers();
        try {
            launched = [];
            render(
                <ZoneTransitionProvider>
                    <Anchors showFirst />
                </ZoneTransitionProvider>,
            );
            expect(launched[launched.length - 1]).toBe(1);
            act(() => {
                vi.advanceTimersByTime(3000);
            });
            expect(launched[launched.length - 1]).toBe(0);
        } finally {
            vi.useRealTimers();
        }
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
