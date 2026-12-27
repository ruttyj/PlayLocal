// The host's "Change game" sheet (B2): a tile per game with its thumbnail, player range, length
// and pitch, then the chosen game's options and the room's voice chat switch. A game's own options
// editor comes last, or beside the rest on a wide screen: it can be long.
import { Suspense } from 'react';
import { GameTheme, Sheet } from '@play/ui-kit';
import { playerRange } from '@/games/registry.js';
import { useGamePlugin } from '@/games/useGamePlugin.jsx';
import { OptionsForm } from './OptionsForm.jsx';

function GameTile({ game, isChosen, onChoose, disabled }) {
    const plugin = useGamePlugin(game.id);
    const { Thumbnail } = plugin;
    return (
        <GameTheme gameId={game.id}>
            <button
                type="button"
                aria-pressed={isChosen}
                disabled={disabled}
                onClick={onChoose}
                className={`flex w-full items-center gap-3 rounded-lg border bg-ink-3 p-2.5 text-left transition-[box-shadow,border-color] ${
                    isChosen ? 'border-acc shadow-[0_0_0_3px_rgb(var(--acc-rgb)/0.25)]' : 'border-hair'
                }`}
            >
                <div className="h-[66px] w-[66px] flex-none overflow-hidden rounded-sm">
                    <Suspense fallback={<div className="skeleton h-full w-full" />}>
                        <Thumbnail size="xs" />
                    </Suspense>
                </div>
                <div className="min-w-0 flex-1">
                    <b className="text-base">{game.name}</b>
                    <div className="text-xs text-tx-2">
                        {playerRange(game)} · {game.plugin.length}
                    </div>
                    <div className="text-xs text-tx-1">{game.plugin.pitch}</div>
                </div>
                {isChosen && <span className="pill-acc">✓</span>}
            </button>
        </GameTheme>
    );
}

/** The chosen game's own editor, for the options a generated form can't show. */
function PluginOptions({ game, room, onChangeOptions }) {
    const { OptionsEditor } = useGamePlugin(game.id);
    if (!OptionsEditor) {
        return null;
    }
    return (
        <div className="game-sheet__editor">
            <Suspense fallback={<div className="skeleton h-24" />}>
                <OptionsEditor
                    gameId={game.id}
                    options={{ ...game.defaultOptions, ...room.options }}
                    defaultOptions={game.defaultOptions}
                    onChange={onChangeOptions}
                />
            </Suspense>
        </div>
    );
}

/** The room's voice chat switch: on or off for everyone, whatever the game's default. */
function VoiceSwitch({ isOn, disabled, onChange }) {
    return (
        <label className="mt-[18px] flex items-center gap-3 rounded-lg border border-hair bg-ink-3 p-3">
            <span className="min-w-0 flex-1">
                <b className="block text-sm">Voice chat</b>
                <span className="text-xs text-tx-2">Players can talk to each other while they play.</span>
            </span>
            <input type="checkbox" className="h-5 w-5 accent-acc" checked={isOn} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
        </label>
    );
}

/**
 * props: open, onOpenChange, games (pickable, with plugin), room, onChooseGame(id),
 * onChangeOptions({ key: value }) -> Promise, isBusy, isVoiceOn, onChangeVoice(enabled)
 */
export function GameSheet({ open, onOpenChange, games, room, onChooseGame, onChangeOptions, isBusy, isVoiceOn, onChangeVoice }) {
    const chosen = games.find((game) => game.id === room.gameId);
    return (
        <Sheet
            open={open}
            onOpenChange={onOpenChange}
            title="Choose a game"
            footer={
                <button type="button" className="btn-primary w-full" onClick={() => onOpenChange(false)}>
                    {chosen ? `Play ${chosen.name}` : 'Done'}
                </button>
            }
        >
            <div className="game-sheet">
                <div>
                    <div className="flex flex-col gap-2.5">
                        {games.map((game) => (
                            <GameTile
                                key={game.id}
                                game={game}
                                isChosen={game.id === room.gameId}
                                disabled={isBusy}
                                onChoose={() => onChooseGame(game.id)}
                            />
                        ))}
                    </div>
                    {chosen && (
                        <>
                            <div className="tiny mb-2 mt-[18px]">{chosen.name} options</div>
                            <OptionsForm
                                game={chosen}
                                options={room.options}
                                editable
                                disabled={isBusy}
                                onChange={(key, value) => onChangeOptions({ [key]: value })}
                            />
                        </>
                    )}
                    <VoiceSwitch isOn={isVoiceOn} disabled={isBusy} onChange={onChangeVoice} />
                </div>
                {chosen && <PluginOptions game={chosen} room={room} onChangeOptions={onChangeOptions} />}
            </div>
            <p className="mt-3 text-xs text-tx-2">Ready marks reset when the game or an option changes.</p>
        </Sheet>
    );
}
