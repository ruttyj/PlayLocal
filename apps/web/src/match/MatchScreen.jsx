// The live match: a top bar (game, sound, menu) and the game plugin's Table. Plays the cues for
// each batch of events (F2) and the turn cue when this seat gets moves to make.
import { Suspense, useEffect, useRef, useState } from 'react';
import { ROOM_ACTION } from '@play/protocol';
import { GameTheme, Sheet, playCuesFor } from '@play/ui-kit';
import { TopBar } from '@/components/TopBar.jsx';
import { SoundButton } from '@/components/SoundButton.jsx';
import { TableSkeleton } from '@/components/Skeletons.jsx';
import { MenuIcon } from '@/components/icons.jsx';
import { useGamePlugin } from '@/games/useGamePlugin.jsx';
import { useRoomActions } from '@/realtime/useRoomActions.js';
import { matchPlayers } from './matchPlayers.js';

/** Plays event cues for every new update, and the turn cue when moves become available. */
function useMatchCues(match) {
    const hadMovesRef = useRef(false);
    useEffect(() => {
        if (!match) {
            return;
        }
        const events = [...match.events];
        const hasMoves = match.legalActions.length > 0;
        if (hasMoves && !hadMovesRef.current) {
            events.push({ type: 'turnStarted', playerId: match.seat });
        }
        hadMovesRef.current = hasMoves;
        playCuesFor(events, match.seat);
    }, [match]);
}

function MatchMenu({ open, onOpenChange, isHost, onRules, onEndMatch, onLeave }) {
    return (
        <Sheet open={open} onOpenChange={onOpenChange} title="Menu">
            <div className="flex flex-col gap-2.5 pb-1">
                <button type="button" className="btn-ghost w-full" onClick={onRules}>
                    Rules
                </button>
                {isHost && (
                    <button type="button" className="btn-ghost w-full" onClick={onEndMatch}>
                        End match and go to the lobby
                    </button>
                )}
                <button type="button" className="btn-ghost w-full text-bad" onClick={onLeave}>
                    Leave the room
                </button>
            </div>
        </Sheet>
    );
}

/** The plugin's Table inside a Suspense, or a note when the client has no table for the game. */
export function GameTable({ plugin, ...tableProps }) {
    if (!plugin) {
        return <p className="glass p-4 text-sm text-tx-2">This app has no table for this game.</p>;
    }
    if (!tableProps.match) {
        return <TableSkeleton />;
    }
    const { Table } = plugin;
    return (
        <Suspense fallback={<TableSkeleton />}>
            <Table {...tableProps} />
        </Suspense>
    );
}

/**
 * props: room, match (this seat's MatchUpdate, or null while it arrives), me, onLeave(),
 * onPlayedThrough(commandCount) for the table to say how far it has played (useFinalMoment)
 */
export function MatchScreen({ room, match, me, onLeave, onPlayedThrough }) {
    const [sheet, setSheet] = useState(null);
    const plugin = useGamePlugin(room.gameId);
    const { run, sendCommand } = useRoomActions(room.id);
    const isHost = room.hostPlayerId === me;
    const players = matchPlayers(room, me);
    useMatchCues(match);

    async function endMatch() {
        setSheet(null);
        await run(ROOM_ACTION.RETURN_TO_LOBBY);
    }

    async function leave() {
        setSheet(null);
        const hasLeft = await run(ROOM_ACTION.LEAVE);
        if (hasLeft) {
            onLeave();
        }
    }

    const RulesSheet = plugin?.RulesSheet;
    return (
        <GameTheme gameId={room.gameId} className="min-h-full">
            <main className="screen">
                <TopBar title={plugin?.name ?? room.gameId} subtitle={`Room ${room.code}`}>
                    <SoundButton />
                    <button type="button" className="icon-btn" aria-label="Menu" onClick={() => setSheet('menu')}>
                        <MenuIcon />
                    </button>
                </TopBar>
                <GameTable plugin={plugin} match={match} room={room} players={players} me={me} sendCommand={sendCommand} readOnly={false} onPlayedThrough={onPlayedThrough} />
            </main>

            <MatchMenu
                open={sheet === 'menu'}
                onOpenChange={(open) => setSheet(open ? 'menu' : null)}
                isHost={isHost}
                onRules={() => setSheet('rules')}
                onEndMatch={endMatch}
                onLeave={leave}
            />
            {RulesSheet && sheet === 'rules' && (
                <Suspense fallback={null}>
                    <RulesSheet open onOpenChange={(open) => setSheet(open ? 'rules' : null)} />
                </Suspense>
            )}
        </GameTheme>
    );
}
