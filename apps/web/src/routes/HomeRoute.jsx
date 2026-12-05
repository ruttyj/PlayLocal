// "/": where anyone can host a room or type a room code. Whoever hosts a room runs its lobby; they
// need not be the server host, nor play on the computer running the server (unless the server
// turned guest rooms off). Most friends never see this page: they arrive by an invite link
// straight into /r/:code.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { LIMITS, ROOM_CODE_ALPHABET } from '@play/protocol';
import { GameTheme, accentFor } from '@play/ui-kit';
import { errorMessage } from '@/api/http.js';
import { useCreateRoom, useIdentity, useMyRooms, useServerConfig } from '@/api/queries.js';
import { NameSheet } from '@/components/NameSheet.jsx';
import { gamePluginFor } from '@/games/registry.js';
import { useHasPendingHostToken } from '@/identity/hostToken.js';

/** Upper-cases and drops anything that can't be in a room code (spaces, dashes, 0/O/1/I/L). */
export function cleanRoomCode(input) {
    let code = '';
    for (const character of input.toUpperCase()) {
        if (ROOM_CODE_ALPHABET.includes(character)) {
            code += character;
        }
    }
    return code.slice(0, LIMITS.ROOM_CODE_MAX_LENGTH);
}

function JoinByCode() {
    const navigate = useNavigate();
    const [code, setCode] = useState('');
    // The server host picks the length of new codes, and older rooms may keep longer ones, so
    // any length the protocol allows can be submitted.
    const isComplete = code.length >= LIMITS.ROOM_CODE_MIN_LENGTH;

    function handleSubmit(event) {
        event.preventDefault();
        if (isComplete) {
            navigate(`/r/${code}`);
        }
    }

    return (
        <form className="glass flex flex-col gap-3 p-4" onSubmit={handleSubmit}>
            <label className="tiny" htmlFor="room-code">
                Join with a code
            </label>
            <input
                id="room-code"
                className="field text-center font-display text-2xl uppercase tracking-[0.3em]"
                value={code}
                onChange={(event) => setCode(cleanRoomCode(event.target.value))}
                placeholder="K7Q4"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                inputMode="text"
            />
            <button type="submit" className="btn-ghost w-full" disabled={!isComplete}>
                Join room
            </button>
        </form>
    );
}

function RoomList({ rooms }) {
    if (rooms.length === 0) {
        return null;
    }
    return (
        <section aria-label="Open rooms">
            <div className="tiny mb-2">Open rooms</div>
            <ul className="flex flex-col gap-2">
                {rooms.map((room) => {
                    const plugin = gamePluginFor(room.gameId);
                    return (
                        <li key={room.id}>
                            <Link
                                to={`/r/${room.code}`}
                                className="glass flex items-center gap-3 px-3.5 py-3 transition-transform active:scale-[0.99]"
                                style={{ '--acc': accentFor(room.gameId) }}
                            >
                                <span className="h-9 w-1.5 rounded-full bg-[var(--acc)]" aria-hidden="true" />
                                <span className="flex-1">
                                    <b className="block">{plugin?.name ?? room.gameId}</b>
                                    <span className="text-xs text-tx-2">
                                        Room {room.code} · {room.members.length} {room.members.length === 1 ? 'player' : 'players'} · {room.status}
                                    </span>
                                </span>
                                <span className="text-tx-2" aria-hidden="true">
                                    ›
                                </span>
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

export function HomeRoute() {
    const navigate = useNavigate();
    const identity = useIdentity();
    const { data: config } = useServerConfig();
    const createRoom = useCreateRoom();
    const rooms = useMyRooms({ enabled: Boolean(identity.data) });
    // A guest with no name yet who tapped "Host a room": the name sheet comes first.
    const [isNamingToHost, setIsNamingToHost] = useState(false);

    const isServerHost = Boolean(identity.data?.isServerHost);
    const canHost = isServerHost || Boolean(config?.allowGuestRooms);
    const hasHostToken = useHasPendingHostToken();
    const needsServerHostName = !identity.isPending && !identity.data && hasHostToken;

    async function createAndOpenRoom() {
        try {
            const room = await createRoom.mutateAsync({});
            navigate(`/r/${room.code}`);
        } catch (error) {
            toast.error(errorMessage(error));
        }
    }

    function handleHostClick() {
        if (identity.data) {
            createAndOpenRoom();
            return;
        }
        setIsNamingToHost(true);
    }

    function handleNamedToHost() {
        setIsNamingToHost(false);
        createAndOpenRoom();
    }

    return (
        <GameTheme gameId={null} className="min-h-full">
            <main className="screen">
                <header className="mt-8 flex flex-col items-center gap-1 text-center">
                    <img src="/icons/icon.svg" alt="" width="72" height="72" className="rounded-[18px] shadow-raised" />
                    <h1 className="display mt-3 text-[44px] uppercase leading-none">Play</h1>
                    <p className="text-sm text-tx-1">Card games with friends. Open the link, pick a name, play.</p>
                    {identity.data && <p className="mt-1 text-xs text-tx-2">Playing as {identity.data.displayName}</p>}
                </header>

                {canHost && !identity.isPending && (
                    <button type="button" className="btn-primary mt-4 w-full" disabled={createRoom.isPending} onClick={handleHostClick}>
                        {createRoom.isPending ? 'Creating…' : 'Host a room'}
                    </button>
                )}

                <JoinByCode />
                <RoomList rooms={rooms.data ?? []} />
            </main>
            <NameSheet
                open={needsServerHostName}
                title="You're hosting"
                description="Choose the name your friends will see."
                submitLabel="Continue"
            />
            <NameSheet
                open={isNamingToHost && !needsServerHostName}
                title="Host a room"
                description="Choose the name your friends will see."
                submitLabel="Create room"
                onSaved={handleNamedToHost}
                onDismiss={() => setIsNamingToHost(false)}
            />
        </GameTheme>
    );
}
