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
                    className="input"
                    inputMode="numeric"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                />
                <button type="submit" className="button" disabled={!isChanged}>Save</button>
            </div>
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
                <button type="button" className="button" onClick={() => run(() => launcher.openDataDir())}>Open</button>
                <button type="button" className="button" onClick={() => change(() => launcher.chooseDataDir())}>Change…</button>
                {!settings.isDefaultDataDir && (
                    <button type="button" className="button" onClick={() => change(() => launcher.resetDataDir())}>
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
                <button type="button" className="button primary" disabled={isHosting} onClick={() => run(() => launcher.installUpdate())}>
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
                <button type="button" className="button" onClick={() => run(() => launcher.downloadUpdate())}>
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
 * The launcher's settings: the port, the data folder, updates and the version.
 * @param {{ launcher: any, isHosting: boolean }} props
 */
export default function SettingsPanel({ launcher, isHosting }) {
    const [settings, setSettings] = useState(null);
    const [version, setVersion] = useState(null);
    const [loadError, setLoadError] = useState(null);
    const [portError, setPortError] = useState(null);

    useEffect(() => {
        launcher.getSettings().then(setSettings, (error) => setLoadError(errorMessage(error)));
        launcher.getAppInfo().then((info) => setVersion(info.version), () => {});
    }, [launcher]);

    async function savePort(changes) {
        setPortError(null);
        try {
            setSettings(await launcher.saveSettings(changes));
        } catch (error) {
            setPortError(errorMessage(error));
        }
    }

    if (loadError) {
        return <p role="alert" className="error-text">Couldn&apos;t load the settings: {loadError}</p>;
    }
    if (settings === null) {
        return <p className="muted">Loading settings…</p>;
    }

    return (
        <section className="panel" aria-labelledby="settings-heading">
            <h2 id="settings-heading">Settings</h2>
            <PortSetting settings={settings} onSave={savePort} error={portError} />
            <DataFolderSetting launcher={launcher} settings={settings} onSettings={setSettings} />
            <UpdateSetting launcher={launcher} isHosting={isHosting} />
            {version && <p className="muted">Version {version}</p>}
        </section>
    );
}
