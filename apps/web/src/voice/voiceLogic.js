// The rules of voice chat on the client, as pure functions of the RoomView and this phone's
// choices. voiceStore.js runs them; tests check them without a microphone.

/**
 * Whether voice chat is on in the room: the host's choice (room.voice.enabled) when they made
 * one, otherwise the game's default (its web plugin's `voice` flag).
 */
export function isVoiceOn(room, plugin) {
    const choice = room?.voice?.enabled ?? null;
    if (choice !== null) {
        return choice;
    }
    return Boolean(plugin?.voice);
}

/** The voice sessions of everyone else in the room's voice: [{ playerId, sessionId }]. */
export function otherSessions(room, mySessionId) {
    const participants = room?.voice?.participants ?? [];
    return participants.filter((participant) => participant.sessionId !== mySessionId);
}

/** Whether the session is listed in the room's voice. */
export function hasSession(room, sessionId) {
    const participants = room?.voice?.participants ?? [];
    return participants.some((participant) => participant.sessionId === sessionId);
}

/**
 * Which of two phones sends the offer: the one with the smaller session id. Both sides work it
 * out the same way from the same two ids, so they never both offer at once.
 */
export function isOfferer(mySessionId, theirSessionId) {
    return mySessionId < theirSessionId;
}

/** The player ids the host has muted for the whole room. */
export function hostMutedIdsOf(room) {
    const ids = new Set();
    for (const member of room?.members ?? []) {
        if (member.voiceMuted) {
            ids.add(member.playerId);
        }
    }
    return ids;
}

/**
 * Whether this phone plays `playerId`'s voice: not while deafened, not someone this phone muted
 * (localMutes, a Set), and not someone the host muted (hostMutedIds, a Set).
 */
export function isAudible(playerId, { deafened, localMutes, hostMutedIds }) {
    if (deafened) {
        return false;
    }
    return !localMutes.has(playerId) && !hostMutedIds.has(playerId);
}

/** Whether this phone's mic goes out: on, not deafened, and not muted by the host. */
export function isMicLive({ micMuted, deafened, isHostMuted }) {
    return !micMuted && !deafened && !isHostMuted;
}

/**
 * The player ids to show as talking: the raw levels (speakingIds) minus anyone this phone can't
 * hear, and minus this phone's own player while its mic is off.
 */
export function visibleSpeakers(speakingIds, { me, isMicOn, deafened, localMutes, hostMutedIds }) {
    const visible = new Set();
    for (const playerId of speakingIds) {
        if (playerId === me) {
            if (isMicOn) {
                visible.add(playerId);
            }
            continue;
        }
        if (isAudible(playerId, { deafened, localMutes, hostMutedIds })) {
            visible.add(playerId);
        }
    }
    return visible;
}

/** A sentence for a failed join: the microphone refused, missing, or anything else. */
export function joinErrorMessage(error) {
    if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
        return 'Allow the microphone for this page to join voice chat.';
    }
    if (error?.name === 'NotFoundError') {
        return 'No microphone was found on this device.';
    }
    if (error?.code === 'voice_off') {
        return 'Voice chat is off in this room.';
    }
    return error?.message || 'Couldn\'t join voice chat.';
}
