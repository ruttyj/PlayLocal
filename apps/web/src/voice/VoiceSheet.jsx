// The voice chat sheet: this phone's mic and deafen, everyone else with a mute that only this
// phone hears, the host's mute for everyone, and leaving voice.
import { ROOM_ACTION } from '@play/protocol';
import { Sheet } from '@play/ui-kit';
import { useRoomActions } from '@/realtime/useRoomActions.js';
import { useVoice } from './useVoice.js';
import { voiceStore, useVoiceStore } from './voiceStore.js';

/** What to say about a member's voice: not in it, connecting, failed, talking or just in. */
function voiceStatusOf(member, { room, peers, speakingIds }) {
    const isInVoice = (room.voice?.participants ?? []).some((participant) => participant.playerId === member.playerId);
    if (!isInVoice) {
        return 'Not in voice';
    }

    const peer = peers.find((candidate) => candidate.playerId === member.playerId);
    if (peer?.state === 'failed') {
        return 'Couldn\'t connect';
    }
    if (peer?.state !== 'connected') {
        return 'Connecting…';
    }
    if (speakingIds.has(member.playerId)) {
        return 'Talking';
    }
    return 'In voice';
}

function PersonRow({ member, status, isMutedHere, isHostMuted, isHost, isBusy, onToggleMute, onToggleHostMute }) {
    return (
        <li className="flex items-center gap-2 rounded-md border border-hair bg-ink-2 px-3 py-2">
            <div className="min-w-0 flex-1">
                <b className="block truncate text-sm">{member.displayName}</b>
                <span className="text-xs text-tx-2">
                    {status}
                    {isHostMuted && ' · muted by the host'}
                </span>
            </div>
            <button type="button" className="pill" aria-pressed={isMutedHere} onClick={onToggleMute}>
                {isMutedHere ? 'Unmute' : 'Mute'}
            </button>
            {isHost && (
                <button type="button" className="pill" aria-pressed={isHostMuted} disabled={isBusy} onClick={onToggleHostMute}>
                    {isHostMuted ? 'Unmute for all' : 'Mute for all'}
                </button>
            )}
        </li>
    );
}

function MyControls({ micMuted, deafened, isHostMuted }) {
    const { toggleMic, toggleDeafen } = voiceStore.getState();
    let micLabel = micMuted ? 'Unmute my mic' : 'Mute my mic';
    if (isHostMuted) {
        micLabel = 'The host muted you';
    }

    return (
        <div className="flex gap-2">
            <button
                type="button"
                className="btn-ghost flex-1"
                aria-pressed={micMuted}
                disabled={isHostMuted || deafened}
                onClick={toggleMic}
            >
                {micLabel}
            </button>
            <button type="button" className="btn-ghost flex-1" aria-pressed={deafened} onClick={toggleDeafen}>
                {deafened ? 'Undeafen' : 'Deafen'}
            </button>
        </div>
    );
}

/** props: open, onOpenChange, room, me */
export function VoiceSheet({ open, onOpenChange, room, me }) {
    const { run, busy } = useRoomActions(room.id);
    const { speakingIds, mutedIds, hostMutedIds } = useVoice();
    const peers = useVoiceStore((state) => state.peers);
    const micMuted = useVoiceStore((state) => state.micMuted);
    const deafened = useVoiceStore((state) => state.deafened);
    const isHost = room.hostPlayerId === me;
    const others = room.members.filter((member) => member.playerId !== me);

    function leave() {
        voiceStore.getState().leaveByChoice();
        onOpenChange(false);
    }

    function toggleHostMute(member) {
        const action = hostMutedIds.has(member.playerId) ? ROOM_ACTION.VOICE_UNMUTE : ROOM_ACTION.VOICE_MUTE;
        run(action, { playerId: member.playerId });
    }

    return (
        <Sheet
            open={open}
            onOpenChange={onOpenChange}
            title="Voice chat"
            footer={
                <button type="button" className="btn-ghost w-full text-bad" onClick={leave}>
                    Leave voice chat
                </button>
            }
        >
            <div className="flex flex-col gap-3">
                <MyControls micMuted={micMuted} deafened={deafened} isHostMuted={hostMutedIds.has(me)} />
                {deafened && <p className="text-xs text-tx-2">You can&apos;t hear anyone, and they can&apos;t hear you.</p>}

                <div className="tiny">Players</div>
                {others.length === 0 && <p className="text-sm text-tx-2">Nobody else is here yet.</p>}
                <ul className="flex flex-col gap-2">
                    {others.map((member) => (
                        <PersonRow
                            key={member.playerId}
                            member={member}
                            status={voiceStatusOf(member, { room, peers, speakingIds })}
                            isMutedHere={mutedIds.has(member.playerId)}
                            isHostMuted={hostMutedIds.has(member.playerId)}
                            isHost={isHost}
                            isBusy={busy !== null}
                            onToggleMute={() => voiceStore.getState().toggleLocalMute(member.playerId)}
                            onToggleHostMute={() => toggleHostMute(member)}
                        />
                    ))}
                </ul>
                <p className="text-xs text-tx-2">
                    Mute only silences someone on this phone. {isHost && '"Mute for all" silences them for everyone until you unmute them.'}
                </p>
            </div>
        </Sheet>
    );
}
