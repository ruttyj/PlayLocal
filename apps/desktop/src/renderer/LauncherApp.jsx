import React, { useState } from 'react';
import HostingPanel from './HostingPanel.jsx';
import HostSeatPanel from './HostSeatPanel.jsx';
import RoomsPanel from './RoomsPanel.jsx';
import SettingsPanel from './SettingsPanel.jsx';
import SharePanel from './SharePanel.jsx';
import { isServerUp, isSessionRunning } from './hostingStatus.js';
import { useHostingSession, useRooms } from './launcherHooks.js';

/**
 * The Home screen: hosting, then (once the server is up) the host's seat and the rooms, and
 * (once the tunnel is up) the share link.
 * @param {{ launcher: any, session: ReturnType<typeof useHostingSession> }} props
 */
function HomeScreen({ launcher, session }) {
    const rooms = useRooms(launcher);
    const { snapshot } = session;
    const serverUp = isServerUp(snapshot.status);

    return (
        <>
            <HostingPanel session={session} />
            {snapshot.url && (
                <SharePanel
                    launcher={launcher}
                    url={snapshot.url}
                    urlChange={session.urlChange}
                    onDismissUrlChange={session.dismissUrlChange}
                />
            )}
            {serverUp && <HostSeatPanel launcher={launcher} />}
            {serverUp && <RoomsPanel rooms={rooms} />}
        </>
    );
}

/**
 * The launcher page. `launcher` is window.launcher from the preload.
 * @param {{ launcher: any }} props
 */
export default function LauncherApp({ launcher }) {
    const [screen, setScreen] = useState('home');
    const session = useHostingSession(launcher);
    const isSettings = screen === 'settings';

    let content = <p className="muted">Loading…</p>;
    if (session.snapshot !== null && isSettings) {
        content = <SettingsPanel launcher={launcher} isHosting={isSessionRunning(session.snapshot.status)} />;
    }
    if (session.snapshot !== null && !isSettings) {
        content = <HomeScreen launcher={launcher} session={session} />;
    }

    return (
        <div className="app">
            <header className="app-header">
                <h1>Play</h1>
                <button
                    type="button"
                    className="button small"
                    aria-pressed={isSettings}
                    onClick={() => setScreen(isSettings ? 'home' : 'settings')}
                >
                    {isSettings ? 'Back' : 'Settings'}
                </button>
            </header>
            <main className="app-main">{content}</main>
        </div>
    );
}
