import React, { useEffect, useState } from 'react';
import { errorMessage } from './errorMessage.js';
import { useRequestError, useUpdateStatus } from './launcherHooks.js';

// --- Port ----------------------------------------------------------------------------------

/**
 * @param {{ settings: any, onSave: (changes: object) => Promise<void>, error: string | null }} props
 */
function PortSetting({ settings, onSave, error }) {
    const [draft, setDraft] = useState(String(settings.preferredPort));

    useEffect(() => {
        setDraft(String(settings.preferredPort));
    }, [settings.preferredPort]);

    const port = Number(draft);
    const isChanged = port !== settings.preferredPort;

    function handleSubmit(event) {
        event.preventDefault();
        onSave({ preferredPort: port });
    }

    return (
        <form className="setting" onSubmit={handleSubmit}>
            <label htmlFor="port-input">Port</label>
            <p className="muted">Tried first when you start hosting; if it&apos;s taken, a free one is used.</p>
            <div className="inline">
                <input
                    id="port-input"
                    className="well input"
                    inputMode="numeric"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                />
                <button type="submit" className="btn-ghost button" disabled={!isChanged}>Save</button>
            </div>
            {error && <p role="alert" className="error-text">{error}</p>}
        </form>
    );
}

// --- Room code length ----------------------------------------------------------------------

// The lengths the server accepts (settingsStore.js checks them again before saving).
const ROOM_CODE_LENGTHS = [4, 5, 6, 7, 8];
// Shown beside each length, cut to size, so the choice is concrete.
const SAMPLE_CODE = 'K7Q4MXRP';

/**
 * @param {{ settings: any, isHosting: boolean, onSave: (changes: object) => Promise<void>,
 *   error: string | null }} props
 */
function RoomCodeLengthSetting({ settings, isHosting, onSave, error }) {
    const [draft, setDraft] = useState(settings.roomCodeLength);

    useEffect(() => {
        setDraft(settings.roomCodeLength);
    }, [settings.roomCodeLength]);

    const isChanged = draft !== settings.roomCodeLength;

    function handleSubmit(event) {
        event.preventDefault();
        onSave({ roomCodeLength: draft });
    }

    return (
        <form className="setting" onSubmit={handleSubmit}>
            <label htmlFor="room-code-length">Room code length</label>
            <p className="muted">
                How many characters a new room&apos;s code has. Short codes are quick to type; long ones are
                hard for strangers to guess.
            </p>
            <div className="inline">
                <select
                    id="room-code-length"
                    className="well input select"
                    value={draft}
                    onChange={(event) => setDraft(Number(event.target.value))}
                >
                    {ROOM_CODE_LENGTHS.map((length) => (
                        <option key={length} value={length}>
                            {length} characters ({SAMPLE_CODE.slice(0, length)})
                        </option>
                    ))}
                </select>
                <button type="submit" className="btn-ghost button" disabled={!isChanged}>Save</button>
            </div>
            <p className="muted">
                Takes effect the next time you start hosting, for rooms made after that. Rooms that already
                exist keep their codes.
                {isHosting && " You're hosting now: stop and start hosting to use a saved change."}
            </p>
            {draft === 4 && (
                <p className="muted">
                    With 4 characters, someone who keeps guessing could find an open room. Pick 6 or more if
                    you share your server link widely.
                </p>
            )}
            {error && <p role="alert" className="error-text">{error}</p>}
        </form>
    );
}

// --- Voice relay ---------------------------------------------------------------------------

const EMPTY_RELAY = { urls: '', username: '', credential: '' };

/**
 * The TURN relay voice chat falls back on when two phones can't reach each other directly
 * (often on cellular). Optional: without one, voice works for most home Wi-Fi.
 * @param {{ settings: any, isHosting: boolean, onSave: (changes: object) => Promise<void>,
 *   error: string | null }} props
 */
function VoiceRelaySetting({ settings, isHosting, onSave, error }) {
    const saved = settings.voiceRelay ?? EMPTY_RELAY;
    const [draft, setDraft] = useState(saved);

    useEffect(() => {
        setDraft(settings.voiceRelay ?? EMPTY_RELAY);
    }, [settings.voiceRelay]);

    const isChanged = draft.urls !== saved.urls
        || draft.username !== saved.username
        || draft.credential !== saved.credential;

    function update(field, value) {
        setDraft((current) => ({ ...current, [field]: value }));
    }

    function handleSubmit(event) {
        event.preventDefault();
        onSave({ voiceRelay: draft });
    }

    return (
        <form className="setting" onSubmit={handleSubmit}>
            <p className="setting-label">Voice chat relay (TURN)</p>
            <p className="muted">
                Optional. If a friend on mobile data can&apos;t hear anyone, a TURN relay passes their voice
                along. Paste the details your TURN provider gives you.
            </p>
            <label htmlFor="voice-relay-urls">Relay URLs</label>
            <input
                id="voice-relay-urls"
                className="well input"
                placeholder="turn:relay.example.com:3478, turns:relay.example.com:443"
                value={draft.urls}
                onChange={(event) => update('urls', event.target.value)}
            />
            <label htmlFor="voice-relay-username">Username</label>
            <input
                id="voice-relay-username"
                className="well input"
                autoComplete="off"
                value={draft.username}
                onChange={(event) => update('username', event.target.value)}
            />
            <label htmlFor="voice-relay-credential">Credential</label>
            <input
                id="voice-relay-credential"
                className="well input"
                type="password"
                autoComplete="off"
                value={draft.credential}
                onChange={(event) => update('credential', event.target.value)}
            />
            <div className="actions">
                <button type="submit" className="btn-ghost button" disabled={!isChanged}>Save</button>
                {settings.voiceRelay && (
                    <button type="button" className="btn-ghost button" onClick={() => onSave({ voiceRelay: null })}>
                        Remove the relay
                    </button>
                )}
            </div>
            <p className="muted">
                Takes effect the next time you start hosting.
                {isHosting && " You're hosting now: stop and start hosting to use a saved change."}
            </p>
            {error && <p role="alert" className="error-text">{error}</p>}
        </form>
    );
}

// --- Data folder ---------------------------------------------------------------------------

/**
 * @param {{ launcher: any, settings: any, onSettings: (settings: any) => void }} props
 */
function DataFolderSetting({ launcher, settings, onSettings }) {
    const { error, run } = useRequestError();

    async function change(request) {
        await run(async () => {
            onSettings(await request());
        });
    }

    return (
        <div className="setting">
            <p className="setting-label">Data folder</p>
            <p className="muted">Where rooms, matches and players are saved. A change applies the next time you start hosting.</p>
            <p className="path">{settings.dataDir}</p>
            <div className="actions">
                <button type="button" className="btn-ghost button" onClick={() => run(() => launcher.openDataDir())}>Open</button>
                <button type="button" className="btn-ghost button" onClick={() => change(() => launcher.chooseDataDir())}>Change…</button>
                {!settings.isDefaultDataDir && (
                    <button type="button" className="btn-ghost button" onClick={() => change(() => launcher.resetDataDir())}>
                        Use the default
                    </button>
                )}
            </div>
            {error && <p role="alert" className="error-text">{error}</p>}
        </div>
    );
}

// --- Updates -------------------------------------------------------------------------------

const UNSUPPORTED_REASONS = {
    'running-from-source': 'Updates install only in the installed app, not when running from source.',
    'macos-unsigned': 'On macOS, download new versions from the release page.',
    'linux-not-appimage': 'Only the AppImage build can update itself.',
    'unsupported-platform': "This system can't install updates from here.",
};

/** @param {{ launcher: any, isHosting: boolean }} props */
function UpdateSetting({ launcher, isHosting }) {
    const status = useUpdateStatus(launcher);
    const { error, run } = useRequestError();
    if (status === null) {
        return null;
    }

    let body = <p className="muted">{UNSUPPORTED_REASONS[status.unsupportedReason]}</p>;
    if (status.canInstall && status.phase === 'downloading') {
        body = <p className="muted">Downloading the update… {status.percent ?? 0}%</p>;
    }
    if (status.canInstall && status.phase === 'ready') {
        body = (
            <div className="actions">
                <button type="button" className="btn-primary button" disabled={isHosting} onClick={() => run(() => launcher.installUpdate())}>
                    Restart to update
                </button>
                {isHosting && <p className="muted">Stop hosting first.</p>}
            </div>
        );
    }
    const canCheck = status.canInstall && (status.phase === 'idle' || status.phase === 'failed');
    if (canCheck) {
        body = (
            <div className="actions">
                <button type="button" className="btn-ghost button" onClick={() => run(() => launcher.downloadUpdate())}>
                    Check for an update
                </button>
            </div>
        );
    }

    return (
        <div className="setting">
            <p className="setting-label">Updates</p>
            {body}
            {status.phase === 'failed' && status.error && <p className="error-text">{status.error}</p>}
            {error && <p role="alert" className="error-text">{error}</p>}
        </div>
    );
}

// --- Screen --------------------------------------------------------------------------------

/**
 * The launcher's settings: the port, the room code length, the voice chat relay, the data
 * folder, updates and the version.
 * @param {{ launcher: any, isHosting: boolean }} props
 */
export default function SettingsPanel({ launcher, isHosting }) {
    const [settings, setSettings] = useState(null);
    const [version, setVersion] = useState(null);
    const [loadError, setLoadError] = useState(null);
    const [portError, setPortError] = useState(null);
    const [roomCodeError, setRoomCodeError] = useState(null);
    const [voiceRelayError, setVoiceRelayError] = useState(null);

    useEffect(() => {
        launcher.getSettings().then(setSettings, (error) => setLoadError(errorMessage(error)));
        launcher.getAppInfo().then((info) => setVersion(info.version), () => {});
    }, [launcher]);

    /** Saves `changes`, showing a failure through `setError` beside the setting it came from. */
    async function save(changes, setError) {
        setError(null);
        try {
            setSettings(await launcher.saveSettings(changes));
        } catch (error) {
            setError(errorMessage(error));
        }
    }

    if (loadError) {
        return <p role="alert" className="error-text">Couldn&apos;t load the settings: {loadError}</p>;
    }
    if (settings === null) {
        return <p className="muted">Loading settings…</p>;
    }

    return (
        <section className="glass panel" aria-labelledby="settings-heading">
            <h2 id="settings-heading">Settings</h2>
            <PortSetting settings={settings} onSave={(changes) => save(changes, setPortError)} error={portError} />
            <RoomCodeLengthSetting
                settings={settings}
                isHosting={isHosting}
                onSave={(changes) => save(changes, setRoomCodeError)}
                error={roomCodeError}
            />
            <VoiceRelaySetting
                settings={settings}
                isHosting={isHosting}
                onSave={(changes) => save(changes, setVoiceRelayError)}
                error={voiceRelayError}
            />
            <DataFolderSetting launcher={launcher} settings={settings} onSettings={setSettings} />
            <UpdateSetting launcher={launcher} isHosting={isHosting} />
            {version && <p className="muted">Version {version}</p>}
        </section>
    );
}
