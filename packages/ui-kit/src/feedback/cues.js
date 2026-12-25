// Haptics and sound cues (F2, option A "full cue table"). A cue table maps an event type to who
// feels it and what they get; cueFor decides for one event on one phone, and playCue performs
// it. Games add their own rows: { ...SHELL_CUES, ...PLAYFLIP_CUES }.
//
// who: 'self'   the player the event is about (event.playerId)
//      'target' the player it is aimed at (event.targetId)
//      'all'    everyone
//
// sound: a sound name, or a function (event, viewerId, view) -> name | null for a row whose
// sound depends on the event (where a card went, what kind of request opened). view is the
// viewer's current game view when the caller passes one, so a game can look a card up.
// haptic: a vibration pattern, or a function of the same shape returning one (or null).
//
// A sound name plays a sound file registered with registerSounds, or else one of the
// synthesised placeholders below.
import { getFeedbackSettings } from './settings.js';

export const SHELL_CUES = {
    turnStarted: { who: 'self', haptic: [20, 40, 20], sound: 'chime' },
    cardMoved: { who: 'all', haptic: null, sound: 'flick' },
    requestOpened: { who: 'target', haptic: [40], sound: 'alert' },
    commandRefused: { who: 'self', haptic: [10, 30, 10], sound: 'thud' },
    matchWon: { who: 'self', haptic: [30, 60, 30, 60, 80], sound: 'fanfare' },
    matchLost: { who: 'all', haptic: null, sound: 'soft' },
};

function concernsViewer(who, event, viewerId) {
    if (who === 'all') {
        return true;
    }
    if (who === 'target') {
        return event.targetId === viewerId;
    }
    return event.playerId === viewerId;
}

// A row's sound or haptic, worked out for this event when the row gives a function.
function fieldOf(value, event, viewerId, view) {
    if (typeof value === 'function') {
        return value(event, viewerId, view) ?? null;
    }
    return value;
}

/**
 * The cue for one event on this viewer's phone, or null for none.
 * settings: { muted, volume, haptics }; view: optional, passed to a row's sound function.
 * Returns { haptic, sound, volume }.
 */
export function cueFor(event, viewerId, cues, settings, view = null) {
    const cue = cues[event.type];
    if (!cue) {
        return null;
    }
    if (!concernsViewer(cue.who, event, viewerId)) {
        return null;
    }

    let haptic = null;
    if (settings.haptics) {
        haptic = fieldOf(cue.haptic, event, viewerId, view);
    }
    let sound = null;
    if (!settings.muted) {
        sound = fieldOf(cue.sound, event, viewerId, view);
    }
    return {
        haptic,
        sound,
        volume: settings.volume,
    };
}

// --- Sound --------------------------------------------------------------

// Placeholder sounds synthesised with Web Audio until the CC0 pack is chosen (F2 open question):
// each is a list of notes { frequency (Hz), at (s from start), length (s), type }.
const SYNTH_SOUNDS = {
    chime: [
        { frequency: 880, at: 0, length: 0.12, type: 'sine' },
        { frequency: 1320, at: 0.09, length: 0.18, type: 'sine' },
    ],
    flick: [{ frequency: 2400, at: 0, length: 0.03, type: 'triangle' }],
    alert: [
        { frequency: 660, at: 0, length: 0.1, type: 'square' },
        { frequency: 660, at: 0.14, length: 0.1, type: 'square' },
    ],
    // Three quick rising beeps: something is about to happen.
    alarm: [
        { frequency: 740, at: 0, length: 0.1, type: 'square' },
        { frequency: 880, at: 0.13, length: 0.1, type: 'square' },
        { frequency: 1175, at: 0.26, length: 0.24, type: 'square' },
    ],
    thud: [{ frequency: 140, at: 0, length: 0.12, type: 'sine' }],
    fanfare: [
        { frequency: 523, at: 0, length: 0.14, type: 'triangle' },
        { frequency: 659, at: 0.12, length: 0.14, type: 'triangle' },
        { frequency: 784, at: 0.24, length: 0.3, type: 'triangle' },
    ],
    soft: [{ frequency: 392, at: 0, length: 0.25, type: 'sine' }],
    // A card turned over for everyone to see: a quick rising swish.
    reveal: [
        { frequency: 1200, at: 0, length: 0.05, type: 'triangle' },
        { frequency: 1800, at: 0.04, length: 0.06, type: 'triangle' },
        { frequency: 2600, at: 0.08, length: 0.08, type: 'sine' },
    ],
    // A falling "wah-wah" over a low hit: a big loss.
    bust: [
        { frequency: 90, at: 0, length: 0.3, type: 'sine' },
        { frequency: 392, at: 0, length: 0.2, type: 'sawtooth' },
        { frequency: 349, at: 0.2, length: 0.2, type: 'sawtooth' },
        { frequency: 311, at: 0.4, length: 0.2, type: 'sawtooth' },
        { frequency: 233, at: 0.6, length: 0.55, type: 'sawtooth' },
    ],
    // A climbing arpeggio that rings out on a chord with a sparkle on top: a big win.
    jackpot: [
        { frequency: 523, at: 0, length: 0.12, type: 'triangle' },
        { frequency: 659, at: 0.09, length: 0.12, type: 'triangle' },
        { frequency: 784, at: 0.18, length: 0.12, type: 'triangle' },
        { frequency: 1047, at: 0.27, length: 0.12, type: 'triangle' },
        { frequency: 1319, at: 0.36, length: 0.12, type: 'triangle' },
        { frequency: 1047, at: 0.48, length: 0.7, type: 'triangle' },
        { frequency: 1319, at: 0.48, length: 0.7, type: 'triangle' },
        { frequency: 1568, at: 0.48, length: 0.7, type: 'triangle' },
        { frequency: 3136, at: 0.56, length: 0.08, type: 'sine' },
        { frequency: 3951, at: 0.66, length: 0.08, type: 'sine' },
        { frequency: 4699, at: 0.76, length: 0.12, type: 'sine' },
    ],
};

let audioContext = null;

// Browsers block audio until the page has had a tap; creating the context lazily on the first
// cue after one is enough, and a failure just means silence.
function getAudioContext() {
    if (audioContext) {
        return audioContext;
    }
    const AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!AudioContextClass) {
        return null;
    }
    try {
        audioContext = new AudioContextClass();
    } catch {
        return null;
    }
    return audioContext;
}

function playNote(context, note, volume) {
    const start = context.currentTime + note.at;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = note.type;
    oscillator.frequency.value = note.frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(volume * 0.25, 0.0002), start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + note.length);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + note.length + 0.02);
}

function playNotes(context, notes, volume) {
    for (const note of notes) {
        playNote(context, note, volume);
    }
}

// --- Sound files ----------------------------------------------------------

// name -> { src, volume, rate }, from registerSounds.
const soundFiles = new Map();
// src -> Promise of the file's bytes (ArrayBuffer), or of null when it couldn't be fetched.
const fetchedBytes = new Map();
// src -> Promise of the decoded AudioBuffer, or of null when it couldn't be decoded.
const decodedBuffers = new Map();

/**
 * Adds sound files that cue rows and playSound can name. Games prefix their names ('pd.cash')
 * so they never replace another game's sounds or the shell's.
 * sounds: { name: { src, volume = 1, rate = 1 } } where src is a URL, volume (0..1) is the
 * file's own level (multiplied by the viewer's volume) and rate its playback speed (which also
 * shifts its pitch).
 */
export function registerSounds(sounds) {
    for (const [name, { src, volume = 1, rate = 1 }] of Object.entries(sounds)) {
        soundFiles.set(name, { src, volume, rate });
    }
}

function fetchBytes(src) {
    if (!fetchedBytes.has(src)) {
        const bytes = fetch(src)
            .then((response) => {
                if (!response.ok) {
                    return null;
                }
                return response.arrayBuffer();
            })
            .catch(() => null);
        fetchedBytes.set(src, bytes);
    }
    return fetchedBytes.get(src);
}

/**
 * Starts fetching every registered sound file, so the first cue doesn't wait on the network.
 * Decoding needs an audio context, which browsers only allow after a tap, so it waits for the
 * first play.
 */
export function preloadSounds() {
    if (typeof globalThis.fetch !== 'function') {
        return;
    }
    for (const { src } of soundFiles.values()) {
        fetchBytes(src);
    }
}

function decodedBuffer(context, src) {
    if (!decodedBuffers.has(src)) {
        const buffer = fetchBytes(src).then((bytes) => {
            if (!bytes) {
                return null;
            }
            // decodeAudioData detaches the bytes, so they are decoded once and the buffer kept.
            return context.decodeAudioData(bytes).catch(() => null);
        });
        decodedBuffers.set(src, buffer);
    }
    return decodedBuffers.get(src);
}

async function playSoundFile(context, soundFile, volume) {
    const buffer = await decodedBuffer(context, soundFile.src);
    if (!buffer) {
        return;
    }
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = soundFile.rate;
    gain.gain.value = volume * soundFile.volume;
    source.connect(gain).connect(context.destination);
    source.start();
}

// --- Playing --------------------------------------------------------------

/**
 * Plays a named sound at `volume` (0..1): a registered sound file if there is one by that name,
 * else a synthesised placeholder. Unknown names and unavailable audio do nothing.
 */
export function playSound(name, volume) {
    const soundFile = soundFiles.get(name);
    const notes = SYNTH_SOUNDS[name];
    if ((!soundFile && !notes) || volume <= 0) {
        return;
    }
    const context = getAudioContext();
    if (!context) {
        return;
    }
    if (context.state === 'suspended') {
        context.resume().catch(() => {});
    }

    if (soundFile) {
        playSoundFile(context, soundFile, volume);
    } else {
        playNotes(context, notes, volume);
    }
}

/** Plays a named sound at the viewer's saved volume, unless they have muted sounds. */
export function playFeedbackSound(name) {
    const settings = getFeedbackSettings();
    if (settings.muted) {
        return;
    }
    playSound(name, settings.volume);
}

/** Vibrates with `pattern` where supported (Android); iOS Safari has no navigator.vibrate. */
export function vibrate(pattern) {
    if (!pattern || typeof globalThis.navigator?.vibrate !== 'function') {
        return;
    }
    try {
        globalThis.navigator.vibrate(pattern);
    } catch {
        // Some browsers throw when vibration isn't allowed yet; a cue is never worth an error.
    }
}

/** Performs a cue from cueFor (null does nothing). */
export function playCue(cue) {
    if (!cue) {
        return;
    }
    vibrate(cue.haptic);
    if (cue.sound) {
        playSound(cue.sound, cue.volume);
    }
}

/**
 * Plays the cues for a batch of events for this viewer with the saved settings. Sounds of the
 * same name in one batch play once (eight cards dealt is one flick, not eight). view is passed
 * on to rows whose sound is a function (see the top of this file).
 */
export function playCuesFor(events, viewerId, cues = SHELL_CUES, view = null) {
    const settings = getFeedbackSettings();
    const playedSounds = new Set();
    for (const event of events ?? []) {
        const cue = cueFor(event, viewerId, cues, settings, view);
        if (!cue) {
            continue;
        }
        if (cue.sound && playedSounds.has(cue.sound)) {
            vibrate(cue.haptic);
            continue;
        }
        if (cue.sound) {
            playedSounds.add(cue.sound);
        }
        playCue(cue);
    }
}
