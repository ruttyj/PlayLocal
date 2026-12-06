import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { VoiceButton } from '@/voice/VoiceButton.jsx';

// The top-bar button: there only while voice chat is on for the room, by the game's default or
// the host's choice.

function roomFor(gameId, enabled = null) {
    return { id: 'room1', gameId, hostPlayerId: 'me', members: [], voice: { enabled, participants: [] } };
}

describe('VoiceButton', () => {
    it('offers to join in a game with voice on by default (PlayFlip)', () => {
        render(<VoiceButton room={roomFor('playflip')} me="me" />);
        expect(screen.getByRole('button', { name: 'Join voice chat (mic on)' })).toBeInTheDocument();
    });

    it('is not there in a game without voice, until the host turns it on', () => {
        const { rerender } = render(<VoiceButton room={roomFor('playskip')} me="me" />);
        expect(screen.queryByRole('button')).toBeNull();

        rerender(<VoiceButton room={roomFor('playskip', true)} me="me" />);
        expect(screen.getByRole('button', { name: 'Join voice chat (mic on)' })).toBeInTheDocument();
    });

    it('is not there when the host turned voice off, even in PlayFlip', () => {
        render(<VoiceButton room={roomFor('playflip', false)} me="me" />);
        expect(screen.queryByRole('button')).toBeNull();
    });
});
