// /r/:code, the link friends open (B1). The lobby's shape loads at once behind the name sheet;
// once the caller has a name they join by code (a member re-entering changes nothing), the
// socket subscribes, and the room's status picks the screen: lobby, match or results.
import { useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ERROR_CODE, ROOM_STATUS } from '@play/protocol';
import { joinRoomByCode, useGames, useIdentity } from '@/api/queries.js';
import { errorMessage } from '@/api/http.js';
import { ConfirmSheet } from '@/components/ConfirmSheet.jsx';
import { NameSheet } from '@/components/NameSheet.jsx';
import { LobbySkeleton } from '@/components/Skeletons.jsx';
import { useResumeExchange } from '@/identity/resumeCode.js';
import { Lobby } from '@/lobby/Lobby.jsx';
import { MatchScreen } from '@/match/MatchScreen.jsx';
import { Results } from '@/match/Results.jsx';
import { useFinalMoment } from '@/match/useFinalMoment.js';
import { roomStore, useRoomEntry } from '@/realtime/roomStore.js';
import { useVoiceRoom } from '@/voice/useVoiceRoom.js';
import { VoiceAudio } from '@/voice/VoiceAudio.jsx';

// While a match is on, a newcomer can't join; the link keeps trying so they land in the lobby
// as soon as it ends (B1).
const RETRY_JOIN_MS = 5000;

// --- Messages instead of a room ---------------------------------------------------

function Notice({ title, children, actionLabel = 'Go to start', onAction }) {
    return (
        <main className="screen items-center justify-center text-center">
            <h1 className="display text-[34px] leading-tight">{title}</h1>
            <p className="max-w-[320px] text-sm text-tx-1">{children}</p>
            <button type="button" className="btn-ghost mt-4 w-full max-w-[320px]" onClick={onAction}>
                {actionLabel}
            </button>
        </main>
    );
}

function JoinProblem({ error, onHome }) {
    if (error.code === ERROR_CODE.WRONG_STATUS) {
        return (
            <Notice title="Match in progress" onAction={onHome}>
                This room is mid-game. Keep this page open: you&apos;ll join the lobby when the match ends.
            </Notice>
        );
    }
    if (error.code === ERROR_CODE.ROOM_FULL) {
        return (
            <Notice title="The room is full" onAction={onHome}>
                Every seat is taken. Keep this page open to take the next one that frees up.
            </Notice>
        );
    }
    if (error.code === ERROR_CODE.ROOM_NOT_FOUND || error.code === ERROR_CODE.BAD_REQUEST) {
        return (
            <Notice title="No room here" onAction={onHome}>
                That link doesn&apos;t lead to an open room. It may have closed; ask for a fresh invite.
            </Notice>
        );
    }
    return (
        <Notice title="Couldn't join" onAction={onHome}>
            {errorMessage(error)}
        </Notice>
    );
}

function isWorthRetrying(error) {
    return error?.code === ERROR_CODE.WRONG_STATUS || error?.code === ERROR_CODE.ROOM_FULL || error?.code === 'network';
}

// --- The joined room ----------------------------------------------------------------

/** Toasts when a match ends early (a player left, the host ended it), so nobody is puzzled. */
function useAbandonedMatchNotice(room) {
    const previousStatusRef = useRef(room?.status);
    useEffect(() => {
        const previous = previousStatusRef.current;
        previousStatusRef.current = room?.status;
        const endedEarly = previous === ROOM_STATUS.PLAYING
            && room?.status === ROOM_STATUS.LOBBY
            && room?.match?.status === 'abandoned';
        if (endedEarly) {
            toast('The match ended early. Back to the lobby.');
        }
    }, [room?.status, room?.match?.status]);
}

function useRoomSubscription(joinedRoom) {
    const roomId = joinedRoom?.id;
    useEffect(() => {
        if (!roomId) {
            return undefined;
        }
        roomStore.getState().subscribe(roomId, joinedRoom);
        return () => roomStore.getState().unsubscribe(roomId);
        // Subscribe once per room id; later RoomViews come over the socket.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [roomId]);
}

function JoinedRoom({ code, identity }) {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { data: games } = useGames();
    const joinKey = ['join', code, identity.playerId];
    const join = useQuery({
        queryKey: joinKey,
        queryFn: () => joinRoomByCode(code),
        retry: false,
        staleTime: Infinity,
        refetchOnWindowFocus: false,
        refetchInterval: (query) => (isWorthRetrying(query.state.error) ? RETRY_JOIN_MS : false),
    });
    useRoomSubscription(join.data);
    const entry = useRoomEntry(join.data?.id);
    const room = entry.room ?? join.data;
    useAbandonedMatchNotice(room);
    const finalMoment = useFinalMoment(room?.status, entry.match);
    // Joins voice chat on entering when the room has it on; out of the room means out of it too.
    useVoiceRoom(room ?? null, identity.playerId, !entry.removed && !entry.error);

    const goHome = () => navigate('/');
    // Out of the room (left, kicked, closed): forget it, so opening the link again joins afresh.
    function leftRoom() {
        roomStore.getState().forget(room.id);
        queryClient.removeQueries({ queryKey: joinKey });
        navigate('/');
    }

    if (join.error && !join.data) {
        return <JoinProblem error={join.error} onHome={goHome} />;
    }
    if (!room) {
        return <LobbySkeleton />;
    }
    // A refused subscribe (not a member any more) means the same as being removed.
    if (entry.removed || entry.error) {
        return (
            <Notice title="You're out of this room" onAction={leftRoom}>
                The host removed you, or the room closed.
            </Notice>
        );
    }

    if (room.status === ROOM_STATUS.CLOSED) {
        return (
            <Notice title="This room has closed" onAction={goHome}>
                Ask the host for a new invite.
            </Notice>
        );
    }

    // A match that just ended stays on screen for its final moment before the results.
    let screen = <Lobby room={room} me={identity.playerId} games={games} onLeave={leftRoom} />;
    if (room.status === ROOM_STATUS.PLAYING || finalMoment.isShowingFinalMoment) {
        screen = (
            <MatchScreen
                room={room}
                match={entry.match}
                me={identity.playerId}
                onLeave={leftRoom}
                onPlayedThrough={finalMoment.onPlayedThrough}
            />
        );
    } else if (room.status === ROOM_STATUS.FINISHED) {
        screen = <Results room={room} match={entry.match} me={identity.playerId} onLeave={leftRoom} />;
    }

    // VoiceAudio stays in the same place whichever screen shows, so voices don't cut out
    // between the lobby, the match and the results.
    return (
        <>
            {screen}
            <VoiceAudio />
        </>
    );
}

// --- Continuing from another device ---------------------------------------------------

/** What shows while a link from another device makes this one its player, or can't. */
function ResumeScreen({ resume, guest }) {
    const navigate = useNavigate();
    // Replaced, so going back doesn't open the room as whoever this device is now.
    const goHome = () => navigate('/', { replace: true });

    if (resume.error) {
        return (
            <Notice title="Couldn't continue here" onAction={goHome}>
                {errorMessage(resume.error)}
            </Notice>
        );
    }
    return (
        <>
            <LobbySkeleton />
            <ConfirmSheet
                open={resume.isAsking}
                onOpenChange={goHome}
                title={`Replace ${guest?.displayName} on this device?`}
                description="You'll carry on as the player from your other device. The one on this device can't be brought back."
                confirmLabel="Replace"
                isDanger
                onConfirm={resume.replaceGuest}
            />
        </>
    );
}

// --- Route --------------------------------------------------------------------------

export function RoomRoute() {
    const { code } = useParams();
    const identity = useIdentity();
    const resume = useResumeExchange(identity.data);
    const normalisedCode = (code ?? '').toUpperCase();

    if (identity.isPending) {
        return <LobbySkeleton />;
    }
    if (identity.error) {
        return (
            <Notice title="Can't reach the server" onAction={() => identity.refetch()} actionLabel="Try again">
                {errorMessage(identity.error)}
            </Notice>
        );
    }
    // Before the name sheet and the room, so neither they nor the socket start as anyone else.
    if (!resume.isSettled) {
        return <ResumeScreen resume={resume} guest={identity.data} />;
    }
    if (!identity.data) {
        return (
            <>
                <LobbySkeleton />
                <NameSheet open title="Join the room" submitLabel="Take a seat" />
            </>
        );
    }
    return <JoinedRoom code={normalisedCode} identity={identity.data} />;
}
