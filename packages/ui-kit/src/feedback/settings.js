// The viewer's feedback settings (F2): sound, haptics and motion, kept per device in
// localStorage. A tiny external store read with useSyncExternalStore, so the kit doesn't need a
// state library and every component sees the same values.
import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'play.feedback';

export const DEFAULT_FEEDBACK_SETTINGS = Object.freeze({
    muted: false,
    // 0..1; sound is on at 70% by default (F2).
    volume: 0.7,
    haptics: true,
    // 'system' follows prefers-reduced-motion; 'reduced' and 'full' override it.
    motion: 'system',
});

const MOTION_CHOICES = ['system', 'reduced', 'full'];

const listeners = new Set();
let current = readStored();

// localStorage can be missing or throw (private windows, blocked storage); defaults then.
function readStored() {
    try {
        const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
        if (!raw) {
            return DEFAULT_FEEDBACK_SETTINGS;
        }
        return sanitise(JSON.parse(raw));
    } catch {
        return DEFAULT_FEEDBACK_SETTINGS;
    }
}

function writeStored(settings) {
    try {
        globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // Not saved; the setting still holds for this page.
    }
}

/** Keeps only known fields with valid values, so a hand-edited or old entry can't break anything. */
function sanitise(stored) {
    const settings = { ...DEFAULT_FEEDBACK_SETTINGS };
    if (typeof stored?.muted === 'boolean') {
        settings.muted = stored.muted;
    }
    if (typeof stored?.volume === 'number' && stored.volume >= 0 && stored.volume <= 1) {
        settings.volume = stored.volume;
    }
    if (typeof stored?.haptics === 'boolean') {
        settings.haptics = stored.haptics;
    }
    if (MOTION_CHOICES.includes(stored?.motion)) {
        settings.motion = stored.motion;
    }
    return settings;
}

export function getFeedbackSettings() {
    return current;
}

/** Merges `changes` into the settings, saves them and tells every subscriber. */
export function updateFeedbackSettings(changes) {
    current = sanitise({ ...current, ...changes });
    writeStored(current);
    for (const listener of listeners) {
        listener();
    }
}

function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** The current settings; re-renders when they change. */
export function useFeedbackSettings() {
    return useSyncExternalStore(subscribe, getFeedbackSettings, getFeedbackSettings);
}
