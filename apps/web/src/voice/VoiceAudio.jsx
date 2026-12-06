// Plays the other phones' voices: one hidden <audio> per connected peer, muted when this phone is
// deafened, muted that player, or the host muted them.
import { useEffect, useRef } from 'react';
import { hostMutedIdsOf, isAudible } from './voiceLogic.js';
import { useVoiceStore } from './voiceStore.js';

const UNLOCKING_EVENTS = ['pointerdown', 'keydown'];

/** Starts the audio; returns a promise that rejects when the browser refuses. jsdom can't play. */
function tryToPlay(audio) {
    try {
        return audio.play?.() ?? Promise.resolve();
    } catch (error) {
        return Promise.reject(error);
    }
}

/**
 * Plays `audio`. Voice joins by itself on entering a room, so there may have been no tap yet,
 * and some browsers refuse sound until there is one: then it tries again on the first tap or key
 * press anywhere on the page. Returns a cleanup that stops waiting.
 */
function playWhenAllowed(audio) {
    let isWaiting = false;
    // The refusal arrives later; by then the peer may be gone and nothing should wait for it.
    let isCancelled = false;

    function retryOnInteraction() {
        removeListeners();
        tryToPlay(audio).catch(() => {});
    }

    function removeListeners() {
        if (!isWaiting) {
            return;
        }
        isWaiting = false;
        for (const eventName of UNLOCKING_EVENTS) {
            document.removeEventListener(eventName, retryOnInteraction, true);
        }
    }

    function stopWaiting() {
        isCancelled = true;
        removeListeners();
    }

    tryToPlay(audio).catch((error) => {
        if (isCancelled || error?.name !== 'NotAllowedError') {
            return;
        }
        isWaiting = true;
        for (const eventName of UNLOCKING_EVENTS) {
            document.addEventListener(eventName, retryOnInteraction, true);
        }
    });

    return stopWaiting;
}

function PeerAudio({ stream, muted }) {
    const audioRef = useRef(null);

    useEffect(() => {
        const audio = audioRef.current;
        audio.srcObject = stream;
        return playWhenAllowed(audio);
    }, [stream]);

    useEffect(() => {
        audioRef.current.muted = muted;
    }, [muted]);

    return <audio ref={audioRef} autoPlay playsInline />;
}

export function VoiceAudio() {
    const peers = useVoiceStore((state) => state.peers);
    const deafened = useVoiceStore((state) => state.deafened);
    const localMutes = useVoiceStore((state) => state.localMutes);
    const room = useVoiceStore((state) => state.room);
    const hostMutedIds = hostMutedIdsOf(room);

    const playing = peers.filter((peer) => peer.stream !== null);
    if (playing.length === 0) {
        return null;
    }
    return (
        <div hidden data-testid="voice-audio">
            {playing.map((peer) => (
                <PeerAudio
                    key={peer.sessionId}
                    stream={peer.stream}
                    muted={!isAudible(peer.playerId, { deafened, localMutes, hostMutedIds })}
                />
            ))}
        </div>
    );
}
