// B2 "Game hero" lobby: the chosen game is the star; seats are one row; game, rules, options
// and invite open as sheets. Non-hosts see the same screen without the host controls (the
// server enforces them anyway).
import { Suspense, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { MEMBER_ROLE, ROOM_ACTION } from '@play/protocol';
import { GameTheme, Seat, seatColor, useMotionPreset } from '@play/ui-kit';
import { TopBar } from '@/components/TopBar.jsx';
import { ConfirmSheet } from '@/components/ConfirmSheet.jsx';
import { PlusIcon, ShareIcon } from '@/components/icons.jsx';
import { useServerConfig } from '@/api/queries.js';
import { pickableGames, playerRange } from '@/games/registry.js';
import { useGamePlugin } from '@/games/useGamePlugin.jsx';
import { useRoomActions } from '@/realtime/useRoomActions.js';
import { useVoice } from '@/voice/useVoice.js';
import { VoiceButton } from '@/voice/VoiceButton.jsx';
import { isVoiceOn } from '@/voice/voiceLogic.js';
import { GameSheet } from './GameSheet.jsx';
import { InviteCard } from './InviteCard.jsx';
import { InviteSheet } from './InviteSheet.jsx';
import { formatOptionValue, inviteUrl, lobbyAction, optionFields, readyResetReason, roomTitle } from './lobbyLogic.js';

// --- Hero -------------------------------------------------------------------

function OptionPills({ game, options }) {
    const fields = optionFields(game.defaultOptions, options, game.plugin.options);
    const changed = fields.filter((field) => !field.isDefault);
    // One that lists the special cards may need more than a line.
    return changed.map((field) => (
        <span key={field.key} className="pill h-auto min-h-6 whitespace-normal rounded-[12px] py-0.5">
            {field.label} {formatOptionValue(field)}
        </span>
    ));
}

function GameHero({ game, room, isHost, onChangeGame, onRules }) {
    const plugin = useGamePlugin(game?.id);
    const { variant, transition } = useMotionPreset();

    if (!game || !plugin) {
        return (
            <div className="glass p-4">
                <div className="display text-[30px]">{room.gameId}</div>
                <p className="text-sm text-tx-2">This game has no table in this app yet.</p>
                {isHost && (
                    <button type="button" className="pill-acc mt-2.5" onClick={onChangeGame}>
                        Change game
                    </button>
                )}
            </div>
        );
    }

    const { Thumbnail } = plugin;
    return (
        <motion.section
            key={game.id}
            className="glass overflow-hidden"
            variants={variant('rise')}
            initial="hidden"
            animate="shown"
            transition={transition}
            aria-label={`Now playing ${game.name}`}
        >
            <div className="h-[150px]">
                <Suspense fallback={<div className="skeleton h-full rounded-none" />}>
                    <Thumbnail size="md" />
                </Suspense>
            </div>
            <div className="px-3.5 pb-3.5 pt-3">
                <div className="flex items-center gap-2">
                    <h2 className="display flex-1 text-[30px] uppercase leading-none">{game.name}</h2>
                    <span className="pill">{playerRange(game)}</span>
                </div>
                <p className="mt-1.5 text-sm text-tx-1">{plugin.summary}</p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {isHost && (
                        <button type="button" className="pill-acc" onClick={onChangeGame}>
                            Change game
                        </button>
                    )}
                    <button type="button" className="pill-acc" onClick={onRules}>
                        Rules
                    </button>
                    <OptionPills game={game} options={room.options} />
                </div>
            </div>
        </motion.section>
    );
}

// --- Seats --------------------------------------------------------------------

function SeatRow({ room, me, isHost, maxSeats, onKick, onInvite }) {
    const openSeats = Math.max(0, maxSeats - room.members.length);
    const { speakingIds, mutedIds, hostMutedIds } = useVoice();
    return (
        <section aria-label="Players">
            <div className="tiny mb-2">
                Players · {room.members.length} of {maxSeats}
            </div>
            <div className="flex flex-wrap justify-start gap-x-1 gap-y-3">
                {room.members.map((member) => {
                    const isMe = member.playerId === me;
                    const canKick = isHost && !isMe;
                    return (
                        <Seat
                            key={member.playerId}
                            playerId={member.playerId}
                            name={member.displayName}
                            color={seatColor(member.seat)}
                            ready={member.ready}
                            offline={!member.online}
                            host={member.role === MEMBER_ROLE.HOST}
                            isMe={isMe}
                            speaking={speakingIds.has(member.playerId)}
                            voiceMuted={mutedIds.has(member.playerId) || hostMutedIds.has(member.playerId)}
                            onTap={canKick ? () => onKick(member) : undefined}
                        />
                    );
                })}
                {openSeats > 0 && (
                    <button type="button" className="pk-seat" onClick={onInvite}>
                        <span className="grid h-10 w-10 place-items-center rounded-full border-[1.5px] border-dashed border-hair-2 text-tx-2">
                            <PlusIcon />
                        </span>
                        <span className="pk-seat__name">Invite</span>
                    </button>
                )}
            </div>
        </section>
    );
}

// --- Bottom button --------------------------------------------------------------

/** The unmistakable "you're ready" state above the button, so the button alone needn't say it. */
function ReadyBanner() {
    return (
        <div className="ready-banner" role="status">
            <span className="ready-banner__check" aria-hidden="true">
                ✓
            </span>
            <span className="min-w-0 flex-1">
                <b className="block text-base">You&apos;re ready</b>
                <span className="text-xs text-tx-1">Waiting for the host to start</span>
            </span>
        </div>
    );
}

function LobbyButton({ action, busy, onRun }) {
    const isDisabled = action.action === null || busy !== null;
    // Taking ready back is the secondary choice: the primary look is for moving the room forward.
    const isPrimary = action.action !== null && !action.isReady;
    return (
        <div className="sticky bottom-0 mt-auto flex flex-col gap-1.5 pt-2" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
            {action.isReady && <ReadyBanner />}
            {action.hint && <p className="text-center text-xs text-tx-2">{action.hint}</p>}
            <button
                type="button"
                className={isPrimary ? 'btn-primary w-full' : 'btn-ghost w-full'}
                disabled={isDisabled}
                onClick={() => onRun(action.action, action.body)}
            >
                {busy === action.action && action.action !== null ? 'One moment…' : action.label}
            </button>
        </div>
    );
}

// --- Ready reset notice ---------------------------------------------------------

/**
 * Toasts when the host's change of game or options clears `me`'s ready mark. Without it the
 * button just flips back to Ready, and a player who looked away thinks they're still ready
 * while the host waits on them.
 */
function useReadyResetNotice(room, me, gameName) {
    const previousRoomRef = useRef(null);
    useEffect(() => {
        const reason = readyResetReason(previousRoomRef.current, room, me);
        previousRoomRef.current = room;
        if (reason === 'game') {
            toast(`The host switched to ${gameName ?? 'another game'}. Tap Ready again.`);
        } else if (reason === 'options') {
            toast('The host changed the options. Tap Ready again.');
        }
    }, [room, me, gameName]);
}

// --- Lobby --------------------------------------------------------------------

/**
 * props: room (RoomView), me (playerId), games (GameSummary[] from the server),
 * onLeave() after the leave action, RulesSheet (the room game's, lazy)
 */
export function Lobby({ room, me, games, onLeave }) {
    const [sheet, setSheet] = useState(null);
    const [kickTarget, setKickTarget] = useState(null);
    const { run, busy } = useRoomActions(room.id);
    const { data: config, refetch: refetchConfig } = useServerConfig();

    const pickable = pickableGames(games);
    const game = pickable.find((candidate) => candidate.id === room.gameId);
    const plugin = useGamePlugin(room.gameId);
    const isHost = room.hostPlayerId === me;
    const action = lobbyAction(room, me, game);
    const title = roomTitle(room);
    const url = inviteUrl(room.code, { publicUrl: config?.publicUrl, origin: window.location.origin });
    const maxSeats = Math.max(game?.maxPlayers ?? room.members.length, room.members.length);
    const hasOpenSeats = room.members.length < maxSeats;
    const RulesSheet = plugin?.RulesSheet;
    useReadyResetNotice(room, me, game?.name);

    async function kick() {
        const isKicked = await run(ROOM_ACTION.KICK, { playerId: kickTarget.playerId });
        if (isKicked) {
            setKickTarget(null);
        }
    }

    async function leave() {
        const hasLeft = await run(ROOM_ACTION.LEAVE);
        if (hasLeft) {
            onLeave();
        }
    }

    // The public URL changes when the tunnel restarts, so it is re-read each time.
    function openInvite() {
        refetchConfig();
        setSheet('invite');
    }

    // The host's switch: an explicit on or off, stored on the room; the game's default otherwise.
    function setVoice(enabled) {
        run(ROOM_ACTION.SET_VOICE, { enabled });
    }

    function chooseGame(gameId) {
        if (gameId !== room.gameId) {
            run(ROOM_ACTION.SET_GAME, { gameId });
        }
    }

    return (
        <GameTheme gameId={room.gameId} className="min-h-full">
            <main className="screen">
                <TopBar title={title} subtitle={`Room ${room.code} · ${room.members.length} of ${maxSeats} seats`} onBack={() => setSheet('leave')} backLabel="Leave room">
                    <VoiceButton room={room} me={me} />
                    <button type="button" className="icon-btn" aria-label="Invite friends" onClick={openInvite}>
                        <ShareIcon />
                    </button>
                </TopBar>

                <GameHero game={game} room={room} isHost={isHost} onChangeGame={() => setSheet('game')} onRules={() => setSheet('rules')} />
                <SeatRow room={room} me={me} isHost={isHost} maxSeats={maxSeats} onKick={setKickTarget} onInvite={openInvite} />
                {hasOpenSeats && <InviteCard url={url} code={room.code} onShare={openInvite} />}
                <LobbyButton action={action} busy={busy} onRun={run} />
            </main>

            <InviteSheet open={sheet === 'invite'} onOpenChange={(open) => setSheet(open ? 'invite' : null)} url={url} title={title} />
            {isHost && (
                <GameSheet
                    open={sheet === 'game'}
                    onOpenChange={(open) => setSheet(open ? 'game' : null)}
                    games={pickable}
                    room={room}
                    isBusy={busy !== null}
                    onChooseGame={chooseGame}
                    onChangeOptions={(options) => run(ROOM_ACTION.SET_OPTIONS, { options })}
                    isVoiceOn={isVoiceOn(room, plugin)}
                    onChangeVoice={setVoice}
                />
            )}
            {RulesSheet && sheet === 'rules' && (
                <Suspense fallback={null}>
                    <RulesSheet open onOpenChange={(open) => setSheet(open ? 'rules' : null)} />
                </Suspense>
            )}
            <ConfirmSheet
                open={kickTarget !== null}
                onOpenChange={(open) => !open && setKickTarget(null)}
                title={`Remove ${kickTarget?.displayName ?? ''}?`}
                description="They can join again with the invite link."
                confirmLabel="Remove"
                isDanger
                isBusy={busy !== null}
                onConfirm={kick}
            />
            <ConfirmSheet
                open={sheet === 'leave'}
                onOpenChange={(open) => setSheet(open ? 'leave' : null)}
                title="Leave the room?"
                description={isHost ? 'The next player becomes the host.' : 'You can come back with the invite link.'}
                confirmLabel="Leave"
                isDanger
                isBusy={busy !== null}
                onConfirm={leave}
            />
        </GameTheme>
    );
}
