// The voice chat button in the top bar, beside the game-sound button (which only mutes card
// sounds). Voice joins by itself on entering the room (useVoiceRoom); out of voice (left by
// choice, or the mic was refused) the button joins, mic on; in voice it shows the mic's state and
// opens the voice sheet. Hidden while voice chat is off for the room.
import { useState } from 'react';
import { HeadphonesOffIcon, MicIcon, MicOffIcon } from '@/components/icons.jsx';
import { gamePluginFor } from '@/games/registry.js';
import { useVoice } from './useVoice.js';
import { isVoiceOn } from './voiceLogic.js';
import { VoiceSheet } from './VoiceSheet.jsx';
import { voiceStore, useVoiceStore } from './voiceStore.js';

/** The icon and label for the button while in voice. */
function inVoiceLook({ deafened, micMuted, isHostMuted }) {
    if (deafened) {
        return { Icon: HeadphonesOffIcon, label: 'Voice chat: deafened' };
    }
    if (isHostMuted) {
        return { Icon: MicOffIcon, label: 'Voice chat: muted by the host' };
    }
    if (micMuted) {
        return { Icon: MicOffIcon, label: 'Voice chat: mic muted' };
    }
    return { Icon: MicIcon, label: 'Voice chat: mic on' };
}

/** props: room (RoomView), me (playerId) */
export function VoiceButton({ room, me }) {
    const [isSheetOpen, setIsSheetOpen] = useState(false);
    const status = useVoiceStore((state) => state.status);
    const micMuted = useVoiceStore((state) => state.micMuted);
    const deafened = useVoiceStore((state) => state.deafened);
    const { speakingIds, hostMutedIds } = useVoice();

    if (!isVoiceOn(room, gamePluginFor(room.gameId))) {
        return null;
    }

    if (status !== 'on') {
        const isJoining = status === 'joining';
        return (
            <button
                type="button"
                className="icon-btn voice-btn"
                data-state="off"
                aria-label={isJoining ? 'Joining voice chat…' : 'Join voice chat (mic on)'}
                aria-busy={isJoining}
                disabled={isJoining}
                onClick={() => voiceStore.getState().join(room.id, me)}
            >
                <MicIcon />
            </button>
        );
    }

    const { Icon, label } = inVoiceLook({ deafened, micMuted, isHostMuted: hostMutedIds.has(me) });
    return (
        <>
            <button
                type="button"
                className="icon-btn voice-btn"
                data-state="on"
                data-speaking={speakingIds.has(me) ? '' : undefined}
                aria-label={label}
                onClick={() => setIsSheetOpen(true)}
            >
                <Icon />
            </button>
            <VoiceSheet open={isSheetOpen} onOpenChange={setIsSheetOpen} room={room} me={me} />
        </>
    );
}
