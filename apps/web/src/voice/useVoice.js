// What a screen or a game table may read about voice chat. A table can ring whoever is talking
// and mark who is muted; it doesn't have to: the shell's own seats and voice sheet show the same.
//
//   const { speakingIds, mutedIds, hostMutedIds } = useVoice();
//   speakingIds.has(player.playerId)
import { useMemo } from 'react';
import { hostMutedIdsOf, isMicLive, visibleSpeakers } from './voiceLogic.js';
import { useVoiceStore } from './voiceStore.js';

/**
 * {
 *   isOn          this phone is in voice chat
 *   speakingIds   Set of player ids talking now that this phone can hear (its own player
 *                 while its mic is live)
 *   mutedIds      Set of player ids this phone muted
 *   hostMutedIds  Set of player ids the host muted for everyone
 * }
 */
export function useVoice() {
    const status = useVoiceStore((state) => state.status);
    const me = useVoiceStore((state) => state.me);
    const room = useVoiceStore((state) => state.room);
    const rawSpeakingIds = useVoiceStore((state) => state.speakingIds);
    const localMutes = useVoiceStore((state) => state.localMutes);
    const micMuted = useVoiceStore((state) => state.micMuted);
    const deafened = useVoiceStore((state) => state.deafened);

    return useMemo(() => {
        const hostMutedIds = hostMutedIdsOf(room);
        const isMicOn = isMicLive({ micMuted, deafened, isHostMuted: hostMutedIds.has(me) });
        const speakingIds = visibleSpeakers(rawSpeakingIds, { me, isMicOn, deafened, localMutes, hostMutedIds });
        return { isOn: status === 'on', speakingIds, mutedIds: localMutes, hostMutedIds };
    }, [status, me, room, rawSpeakingIds, localMutes, micMuted, deafened]);
}
