import React, { useState } from 'react';
import { useWakeLock } from '@play/ui-kit';
import HostingPanel from './HostingPanel.jsx';
import HostSeatPanel from './HostSeatPanel.jsx';
import RoomsPanel from './RoomsPanel.jsx';
import SettingsPanel from './SettingsPanel.jsx';
import SharePanel from './SharePanel.jsx';
import StartingPanel from './StartingPanel.jsx';
import { isServerUp, isSessionRunning, isStartingUp } from './hostingStatus.js';
import { useHostingSession, useRooms } from './launcherHooks.js';

/**
 * The Home screen: hosting, then a loading panel while the server and tunnel start, then the
 * host's seat and the rooms, and the share link once it works. The seat and rooms stay up through
 * that wait and a tunnel restart, since the server keeps answering on this computer.
 * @param {{ launcher: any, session: ReturnType<typeof useHostingSession> }} props
 */
function HomeScreen({ launcher, session }) {
    const rooms = useRooms(launcher);
    const { snapshot } = session;
    const startingUp = isStartingUp(snapshot.status);
    const serverUp = isServerUp(snapshot.status) && !startingUp;

    return (
        <>
            <HostingPanel session={session}>
                {snapshot.url && !startingUp && (
                    <SharePanel
                        launcher={launcher}
                        url={snapshot.url}
                        urlChange={session.urlChange}
                        onDismissUrlChange={session.dismissUrlChange}
                    />
                )}
            </HostingPanel>
            {startingUp && <StartingPanel status={snapshot.status} />}
            {serverUp && <HostSeatPanel launcher={launcher} />}
            {serverUp && <RoomsPanel launcher={launcher} rooms={rooms} tunnelUrl={snapshot.url} />}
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
    useWakeLock();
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
                    className="btn-ghost button small"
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
