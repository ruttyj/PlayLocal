// The live match: a top bar (game, voice chat, sound, continue on another device, menu, reload, full
// screen) and the game plugin's Table. Plays the cues for each batch of events (F2) and the turn cue when this seat gets
// moves to make.
import { Suspense, useEffect, useRef, useState } from 'react';
import { ROOM_ACTION } from '@play/protocol';
import { GameTheme, SHELL_CUES, Sheet, playCuesFor } from '@play/ui-kit';
import { FullScreenButton } from '@/components/FullScreenButton.jsx';
import { ReloadButton } from '@/components/ReloadButton.jsx';
import { TopBar } from '@/components/TopBar.jsx';
import { SoundButton } from '@/components/SoundButton.jsx';
import { ErrorBoundary } from '@/components/ErrorBoundary.jsx';
import { TableSkeleton } from '@/components/Skeletons.jsx';
import { MenuIcon, PhoneIcon } from '@/components/icons.jsx';
import { useGamePlugin } from '@/games/useGamePlugin.jsx';
import { useRoomActions } from '@/realtime/useRoomActions.js';
import { VoiceButton } from '@/voice/VoiceButton.jsx';
import { matchPlayers } from './matchPlayers.js';
import { ResumeSheet } from './ResumeSheet.jsx';

/**
 * Plays event cues for every new update, and the turn cue when moves become available. Whether
 * the seat had moves is remembered per match, so a new match's first turn always chimes.
 * cues: the shell's rows with the game's own (registry.js `cues`) merged over them.
 */
function useMatchCues(match, cues) {
    const lastSeenRef = useRef({ matchId: null, hadMoves: false });
    useEffect(() => {
        if (!match) {
            return;
        }
        const lastSeen = lastSeenRef.current;
        const hadMoves = lastSeen.matchId === match.matchId && lastSeen.hadMoves;
        const hasMoves = match.legalActions.length > 0;

        const events = [...match.events];
        if (hasMoves && !hadMoves) {
            events.push({ type: 'turnStarted', playerId: match.seat });
        }
        lastSeenRef.current = { matchId: match.matchId, hadMoves: hasMoves };
        playCuesFor(events, match.seat, cues, match.view);
    }, [match, cues]);
}

const cuesByGame = new Map();

/** The cue table for a game: SHELL_CUES with its plugin's rows over them, made once per game. */
function cuesForGame(plugin) {
    if (!plugin?.cues) {
        return SHELL_CUES;
    }
    if (!cuesByGame.has(plugin.id)) {
        cuesByGame.set(plugin.id, { ...SHELL_CUES, ...plugin.cues });
    }
    return cuesByGame.get(plugin.id);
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
    // Keyed by match: a new match gets a fresh table, so nothing a table keeps between updates
    // (its log, its playback queue, the cards it has seen) carries over from the last one.
    const { Table } = plugin;
    return (
        <ErrorBoundary key={tableProps.match.matchId}>
            <Suspense fallback={<TableSkeleton />}>
                <Table {...tableProps} />
            </Suspense>
        </ErrorBoundary>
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
    useMatchCues(match, cuesForGame(plugin));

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
                    <VoiceButton room={room} me={me} />
                    <SoundButton />
                    <button
                        type="button"
                        className="icon-btn"
                        aria-label="Continue on another device"
                        title="Continue on another device"
                        onClick={() => setSheet('resume')}
                    >
                        <PhoneIcon />
                    </button>
                    <button type="button" className="icon-btn" aria-label="Menu" onClick={() => setSheet('menu')}>
                        <MenuIcon />
                    </button>
                    <ReloadButton />
                    <FullScreenButton />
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
            {sheet === 'resume' && <ResumeSheet roomCode={room.code} onOpenChange={(open) => setSheet(open ? 'resume' : null)} />}
            {RulesSheet && sheet === 'rules' && (
                <Suspense fallback={null}>
                    <RulesSheet open onOpenChange={(open) => setSheet(open ? 'rules' : null)} />
                </Suspense>
            )}
        </GameTheme>
    );
}
