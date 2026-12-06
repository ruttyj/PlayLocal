// Keeps the voice store in step with the room on screen. Mounted once per joined room (by
// RoomRoute), above the lobby, match and results, so voice carries on between them.
import { useEffect } from 'react';
import { gamePluginFor } from '@/games/registry.js';
import { isVoiceOn } from './voiceLogic.js';
import { voiceStore } from './voiceStore.js';

/**
 * `room` is the live RoomView (or null while it loads); `me` is this phone's player id;
 * `isInRoom` is false once this phone was removed from the room. Voice starts by itself whenever
 * it is on for the room (on entering, or when the host turns it on), unless this phone chose to
 * leave it. Voice ends when it is turned off for the room, when this phone is out of it, and when
 * the room's page closes.
 */
export function useVoiceRoom(room, me, isInRoom) {
    const roomId = room?.id;
    const canUseVoice = isInRoom && room !== null && isVoiceOn(room, gamePluginFor(room?.gameId));

    useEffect(() => {
        if (room) {
            voiceStore.getState().syncRoom(room);
        }
    }, [room]);

    useEffect(() => {
        if (canUseVoice) {
            voiceStore.getState().autoJoin(roomId, me);
        } else {
            voiceStore.getState().leave();
        }
    }, [canUseVoice, roomId, me]);

    useEffect(() => {
        return () => voiceStore.getState().leave();
    }, [roomId]);
}
