// /r/:code, the link friends open (B1). The lobby's shape loads at once behind the name sheet;
// once the caller has a name they join by code (a member re-entering changes nothing), the
// socket subscribes, and the room's status picks the screen: lobby, match or results.
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ERROR_CODE, ROOM_STATUS } from '@play/protocol';
import { joinRoomByCode, useGames, useIdentity } from '@/api/queries.js';
import { errorMessage } from '@/api/http.js';
import { AwaySeats } from '@/components/AwaySeats.jsx';
import { ConfirmSheet } from '@/components/ConfirmSheet.jsx';
import { NameSheet } from '@/components/NameSheet.jsx';
import { LobbySkeleton } from '@/components/Skeletons.jsx';
import { useResumeExchange } from '@/identity/resumeCode.js';
import { Lobby } from '@/lobby/Lobby.jsx';
import { MatchScreen } from '@/match/MatchScreen.jsx';
import { describeSeatChanges } from '@/match/matchPlayers.js';
import { Results } from '@/match/Results.jsx';
import { useFinalMoment } from '@/match/useFinalMoment.js';
import { roomStore, useRoomEntry, useRoomStore } from '@/realtime/roomStore.js';
import { useVoiceRoom } from '@/voice/useVoiceRoom.js';
import { VoiceAudio } from '@/voice/VoiceAudio.jsx';

// While a match is on, a newcomer can't join; the link keeps trying so they land in the lobby
// as soon as it ends (B1).
const RETRY_JOIN_MS = 5000;

// How often to ask who this device is while the live connection is down. A socket can't say why
// the server refuses it, and one reason is a sign-in that a link from the host moved elsewhere.
const RECHECK_IDENTITY_MS = 5000;

// --- Messages instead of a room ---------------------------------------------------

/** `children` is the message; `extra` goes under it, above the button. */
function Notice({ title, children, extra = null, actionLabel = 'Go to start', onAction }) {
    return (
        <main className="screen items-center justify-center text-center">
            <h1 className="display text-[34px] leading-tight">{title}</h1>
            <p className="max-w-[320px] text-sm text-tx-1">{children}</p>
            {extra}
            <button type="button" className="btn-ghost mt-4 w-full max-w-[320px]" onClick={onAction}>
                {actionLabel}
            </button>
        </main>
    );
}

/** Why the room didn't open. During a match, onSeated(room) and onSeatRefused() are AwaySeats'. */
function JoinProblem({ error, code, onHome, onSeated, onSeatRefused }) {
    const awaySeats = <AwaySeats code={code} seats={error.awaySeats} onSeated={onSeated} onRefused={onSeatRefused} />;
    if (error.code === ERROR_CODE.WRONG_STATUS) {
        return (
            <Notice title="Match in progress" extra={awaySeats} onAction={onHome}>
                This room is mid-game. Keep this page open: you&apos;ll join the lobby when the match ends.
            </Notice>
        );
    }
    if (error.code === ERROR_CODE.SEAT_MOVED) {
        return (
            <Notice title="Your seat moved" extra={awaySeats} onAction={onHome}>
                Your seat is being played from another device now. Keep this page open: you&apos;ll join the lobby when the match
                ends.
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

const RETRIED_CODES = [ERROR_CODE.WRONG_STATUS, ERROR_CODE.SEAT_MOVED, ERROR_CODE.ROOM_FULL, 'network'];

function isWorthRetrying(error) {
    return RETRIED_CODES.includes(error?.code);
}

/**
 * Why the room didn't open, or null once it has. The query drops its error on every new try, so it
 * is kept here: otherwise the page, and a question open on it, would close every RETRY_JOIN_MS.
 */
function useLastRefusal(join) {
    const [refusal, setRefusal] = useState(null);
    const latest = join.data ? null : (join.error ?? refusal);
    if (latest !== refusal) {
        setRefusal(latest);
    }
    return latest;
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

/** Toasts when another guest takes over a seat of the match: the name at the table may change. */
function useSeatChangeNotice(room) {
    const previousRoomRef = useRef(room);
    useEffect(() => {
        const sentences = describeSeatChanges(previousRoomRef.current, room);
        previousRoomRef.current = room;
        for (const sentence of sentences) {
            toast(sentence);
        }
    }, [room]);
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
    const refusal = useLastRefusal(join);
    useRoomSubscription(join.data);
    const entry = useRoomEntry(join.data?.id);
    const room = entry.room ?? join.data;
    useAbandonedMatchNotice(room);
    useSeatChangeNotice(room);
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
    // Starts over like someone who has just opened the link: this device has no seat here now.
    function openAgain() {
        roomStore.getState().forget(room.id);
        queryClient.resetQueries({ queryKey: joinKey });
    }

    if (refusal) {
        return (
            <JoinProblem
                error={refusal}
                code={code}
                onHome={goHome}
                onSeated={(seatedRoom) => queryClient.setQueryData(joinKey, seatedRoom)}
                onSeatRefused={join.refetch}
            />
        );
    }
    if (!room) {
        return <LobbySkeleton />;
    }
    // Only on a tap: by itself, a phone left on the table would take a new seat in the lobby.
    if (entry.error?.code === ERROR_CODE.SEAT_MOVED) {
        return (
            <Notice title="Your seat moved" onAction={openAgain} actionLabel="Open the room again">
                Your seat is being played from another device now.
            </Notice>
        );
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

// --- Continuing as the player a link is for -------------------------------------------

/** What shows while a link from another device, or from the host, makes this one its player, or can't. */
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
                description="You'll carry on as the player this link is for. The one on this device can't be brought back."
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
    const isReconnecting = useRoomStore((state) => state.connection === 'reconnecting');
    const identity = useIdentity({ refetchInterval: isReconnecting ? RECHECK_IDENTITY_MS : false });
    const resume = useResumeExchange(identity.data);
    const normalisedCode = (code ?? '').toUpperCase();

    if (identity.isPending) {
        return <LobbySkeleton />;
    }
    // Someone already known stays in their room while the server can't be reached.
    if (identity.error && identity.data === undefined) {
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
