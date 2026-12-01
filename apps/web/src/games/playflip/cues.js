// PlayFlip's rows in the F2 cue table: who feels each game event and what they get. The shell
// already plays SHELL_CUES (card flicks, your turn) when an update arrives; these play when the
// table's playback reaches the event, so the buzz lands with the card.
import { playCuesFor } from '@play/ui-kit';

export const PLAYFLIP_CUES = {
    playerBusted: { who: 'self', haptic: [90, 50, 160], sound: 'thud' },
    luckySeven: { who: 'all', haptic: [30, 60, 30, 60, 120], sound: 'fanfare' },
    playerLockedIn: { who: 'self', haptic: [50], sound: 'alert' },
    tripleDrawStarted: { who: 'self', haptic: [25, 40, 25, 40, 25], sound: 'alert' },
    lifelineUsed: { who: 'self', haptic: [30, 30, 60], sound: 'chime' },
    lifelineGiven: { who: 'target', haptic: [30], sound: 'chime' },
    playerStayed: { who: 'self', haptic: [15], sound: 'soft' },
    roundScored: { who: 'all', haptic: null, sound: 'chime' },
};

// cueFor finds a 'target' cue's player in event.targetId; the Lifeline's receiver is toPlayerId.
function withCueTargets(events) {
    return events.map((event) => {
        if (event.type === 'lifelineGiven') {
            return { ...event, targetId: event.toPlayerId };
        }
        return event;
    });
}

/** Plays the cues for one playback step's events on this viewer's phone. */
export function playStepCues(events, viewerId) {
    playCuesFor(withCueTargets(events), viewerId, PLAYFLIP_CUES);
}
