// B3 "Results screen": the winner, the ranking, and the fork between "again" (Rematch) and
// "something else" (Back to lobby). Both are the host's (the server allows only the host);
// everyone else sees who they're waiting for, and can look at the final table.
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ROOM_ACTION } from '@play/protocol';
import { Avatar, GameTheme, TurnTimerRing, playCuesFor, useMotionPreset } from '@play/ui-kit';
import { TopBar } from '@/components/TopBar.jsx';
import { useGamePlugin } from '@/games/useGamePlugin.jsx';
import { useRoomActions } from '@/realtime/useRoomActions.js';
import { VoiceButton } from '@/voice/VoiceButton.jsx';
import { GameTable } from './MatchScreen.jsx';
import { matchPlayers } from './matchPlayers.js';
import { rankPlayers, winnerHeadline } from './ranking.js';

const CONFETTI_COLORS = ['#e8b04b', '#8b7cff', '#2fd3c4', '#ff5a86', '#3ddc97'];
const CONFETTI_COUNT = 28;

function Confetti() {
    const pieces = [];
    for (let index = 0; index < CONFETTI_COUNT; index += 1) {
        const left = (index * 37) % 100;
        const delay = (index % 7) * 0.12;
        pieces.push(
            <motion.i
                key={index}
                className="absolute top-0 block h-2 w-1.5 rounded-[2px]"
                style={{ left: `${left}%`, background: CONFETTI_COLORS[index % CONFETTI_COLORS.length] }}
                initial={{ y: -20, opacity: 0, rotate: 0 }}
                animate={{ y: 320, opacity: [0, 1, 1, 0], rotate: 360 + index * 20 }}
                transition={{ duration: 2.2, delay, ease: 'easeOut' }}
            />,
        );
    }
    return (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-80 overflow-hidden" aria-hidden="true">
            {pieces}
        </div>
    );
}

function RankRow({ player, me }) {
    const isMe = player.playerId === me;
    return (
        <li
            className={`flex items-center gap-2.5 rounded-md border bg-ink-2 px-3 py-2.5 ${player.isWinner ? 'border-acc/50' : 'border-hair'}`}
        >
            <span className={`w-6 font-display text-xl font-bold ${player.isWinner ? 'text-acc' : 'text-tx-2'}`}>{player.position}</span>
            <Avatar name={player.name} color={player.color} size="sm" />
            <b className="flex-1 truncate">
                {player.name}
                {isMe && ' (you)'}
            </b>
            {player.score !== null && <span className="font-display text-xl font-bold tabular-nums">{player.score}</span>}
        </li>
    );
}

function useResultCue(ranking, me) {
    useEffect(() => {
        const myPlace = ranking.find((player) => player.playerId === me);
        if (!myPlace) {
            return;
        }
        const type = myPlace.isWinner ? 'matchWon' : 'matchLost';
        playCuesFor([{ type, playerId: me }], me);
        // Once per results screen: the ranking doesn't change while it shows.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
}

/** props: room, match (MatchUpdate or null), me, onLeave() */
export function Results({ room, match, me, onLeave }) {
    const [isShowingTable, setIsShowingTable] = useState(false);
    const plugin = useGamePlugin(room.gameId);
    const { run, busy } = useRoomActions(room.id);
    const { reduced, variant, transition } = useMotionPreset('cinematic');

    const outcome = room.match?.outcome ?? match?.outcome ?? null;
    const ranking = rankPlayers(outcome, room.match?.seats, room.members);
    const winners = ranking.filter((player) => player.isWinner);
    const isHost = room.hostPlayerId === me;
    const amWinner = winners.some((player) => player.playerId === me);
    const host = room.members.find((member) => member.playerId === room.hostPlayerId);
    useResultCue(ranking, me);

    if (isShowingTable) {
        return (
            <GameTheme gameId={room.gameId} className="min-h-full">
                <main className="screen">
                    <TopBar title="Final table" subtitle={plugin?.name} onBack={() => setIsShowingTable(false)} backLabel="Back to results">
                        <VoiceButton room={room} me={me} />
                    </TopBar>
                    <GameTable plugin={plugin} match={match} room={room} players={matchPlayers(room, me)} me={me} sendCommand={async () => {}} readOnly />
                </main>
            </GameTheme>
        );
    }

    return (
        <GameTheme gameId={room.gameId} className="relative min-h-full overflow-hidden">
            {amWinner && !reduced && <Confetti />}
            {/* The results have no top bar; voice chat keeps its button in the same corner. */}
            <div className="absolute right-4 top-4 z-10">
                <VoiceButton room={room} me={me} />
            </div>
            <main className="screen">
                <motion.section className="mt-6 flex flex-col items-center text-center" variants={variant('pop')} initial="hidden" animate="shown" transition={transition}>
                    <div className="text-[34px] leading-none text-acc" aria-hidden="true">
                        ♛
                    </div>
                    {winners[0] && (
                        <div className="my-2">
                            <TurnTimerRing progress={1}>
                                <Avatar name={winners[0].name} color={winners[0].color} size="lg" />
                            </TurnTimerRing>
                        </div>
                    )}
                    <h1 className="display text-[44px] uppercase leading-none">{winnerHeadline(ranking, me)}</h1>
                    <p className="mt-1 text-xs text-tx-2">
                        {plugin?.name ?? room.gameId} · {match?.commandCount ?? 0} moves
                    </p>
                </motion.section>

                <ol className="mt-2 flex flex-col gap-1.5" aria-label="Ranking">
                    {ranking.map((player) => (
                        <RankRow key={player.seat} player={player} me={me} />
                    ))}
                </ol>

                <div className="mt-auto flex flex-col gap-2.5 pt-3">
                    {isHost ? (
                        <button type="button" className="btn-primary w-full" disabled={busy !== null} onClick={() => run(ROOM_ACTION.REMATCH)}>
                            Rematch
                        </button>
                    ) : (
                        <div className="btn-ghost w-full text-tx-1" role="status">
                            Waiting for {host?.displayName ?? 'the host'} to choose
                        </div>
                    )}
                    <div className="flex gap-2.5">
                        <button type="button" className="btn-ghost btn-sm h-[46px] flex-1" disabled={!match} onClick={() => setIsShowingTable(true)}>
                            See final table
                        </button>
                        {isHost ? (
                            <button type="button" className="btn-ghost btn-sm h-[46px] flex-1" disabled={busy !== null} onClick={() => run(ROOM_ACTION.RETURN_TO_LOBBY)}>
                                Back to lobby
                            </button>
                        ) : (
                            <button
                                type="button"
                                className="btn-ghost btn-sm h-[46px] flex-1"
                                disabled={busy !== null}
                                onClick={async () => {
                                    if (await run(ROOM_ACTION.LEAVE)) {
                                        onLeave();
                                    }
                                }}
                            >
                                Leave room
                            </button>
                        )}
                    </div>
                </div>
            </main>
        </GameTheme>
    );
}
