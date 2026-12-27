// The lobby's decisions as pure functions, so they can be tested without rendering:
// the big bottom button, the option fields for a game, and the invite link.
import { MEMBER_ROLE, ROOM_ACTION } from '@play/protocol';

// --- The big button (B2) --------------------------------------------------

/**
 * What the lobby's bottom button says and does for `me` (a playerId).
 * `game` is the room's GameSummary (for the player range), or undefined while loading.
 * Returns { label, action, body?, hint?, isReady? }; action null means a disabled button.
 * isReady true means `me` is ready: the lobby shows that plainly, and the button that takes it
 * back is a secondary one.
 * The host's Start is their ready (B2); everyone else must be ready first, as the server checks.
 */
export function lobbyAction(room, me, game) {
    const members = room.members;
    const mine = members.find((member) => member.playerId === me);
    if (!mine) {
        return { label: 'Joining…', action: null };
    }
    if (mine.role !== MEMBER_ROLE.HOST) {
        return readyToggle(mine);
    }

    const missing = (game?.minPlayers ?? 1) - members.length;
    if (missing > 0) {
        return { label: `Need ${missing} more ${missing === 1 ? 'player' : 'players'}`, action: null, hint: 'Invite friends to fill the seats' };
    }
    if (game && members.length > game.maxPlayers) {
        return { label: `Too many for ${game.name}`, action: null, hint: `${game.name} takes at most ${game.maxPlayers}` };
    }

    const waitingFor = members.filter((member) => member.role !== MEMBER_ROLE.HOST && !member.ready);
    if (waitingFor.length > 0) {
        const others = members.length - 1;
        return {
            label: `Waiting for ${waitingFor[0].displayName}`,
            action: null,
            hint: `${others - waitingFor.length} of ${others} ready`,
        };
    }
    return { label: 'Start', action: ROOM_ACTION.START };
}

function readyToggle(mine) {
    if (mine.ready) {
        return { label: 'Not ready', action: ROOM_ACTION.READY, body: { ready: false }, isReady: true };
    }
    return { label: 'Ready', action: ROOM_ACTION.READY, body: { ready: true }, hint: "The host can start once you're ready", isReady: false };
}

// --- Ready marks cleared by the host ------------------------------------------

/**
 * Why `me`'s ready mark was just cleared by the host, comparing the room before and after one
 * update: 'game' (another game was chosen), 'options' (an option changed), or null when it
 * wasn't cleared, or was cleared by `me` themselves. The server clears every ready mark on
 * either change, so players need telling: their button just flips back without a word.
 * `previousRoom` is null before the first update.
 */
export function readyResetReason(previousRoom, room, me) {
    if (!previousRoom) {
        return null;
    }

    const wasReady = memberOf(previousRoom, me)?.ready === true;
    const isReady = memberOf(room, me)?.ready === true;
    if (!wasReady || isReady) {
        return null;
    }

    if (previousRoom.gameId !== room.gameId) {
        return 'game';
    }
    if (JSON.stringify(previousRoom.options) !== JSON.stringify(room.options)) {
        return 'options';
    }
    return null;
}

function memberOf(room, playerId) {
    return room.members.find((member) => member.playerId === playerId);
}

// --- Options (generated from defaultOptions) --------------------------------

/** 'cardsDrawnPerTurn' -> 'Cards drawn per turn' */
export function humanise(key) {
    const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

function kindOf(defaultValue, hint) {
    if (hint.describe) {
        return 'custom';
    }
    if (hint.choices) {
        return 'choice';
    }
    if (typeof defaultValue === 'boolean') {
        return 'toggle';
    }
    if (typeof defaultValue === 'number' || defaultValue === null) {
        return 'number';
    }
    if (typeof defaultValue === 'object') {
        return 'custom';
    }
    return 'text';
}

/**
 * The form fields for a game's options, one per key of its defaultOptions, in that order.
 * `hints` are the plugin's per-option extras ({ label, min, max, step, choices, nullLabel, describe }).
 * A null default is a number the game works out itself ("Auto") unless the host sets one.
 * An object default is 'custom': only the plugin's own OptionsEditor can change it. So is an
 * option with a describe(options, defaultOptions), which puts it into words for the lobby, or
 * gives null when there is nothing to say.
 * Field: { key, label, kind: 'number'|'toggle'|'choice'|'text'|'custom', value, min, max, step,
 *          choices, nullable, nullLabel, description, isDefault }
 */
export function optionFields(defaultOptions, currentOptions, hints = {}) {
    const options = { ...defaultOptions, ...currentOptions };
    const fields = [];
    for (const [key, defaultValue] of Object.entries(defaultOptions ?? {})) {
        const hint = hints[key] ?? {};
        const value = options[key];
        const description = hint.describe?.(options, defaultOptions) ?? null;
        const isDefault = hint.describe ? description === null : JSON.stringify(value) === JSON.stringify(defaultValue);
        fields.push({
            key,
            label: hint.label ?? humanise(key),
            kind: kindOf(defaultValue, hint),
            value,
            min: hint.min ?? 0,
            max: hint.max ?? 999,
            step: hint.step ?? 1,
            choices: hint.choices ?? null,
            nullable: defaultValue === null,
            nullLabel: hint.nullLabel ?? 'Auto',
            description,
            isDefault,
        });
    }
    return fields;
}

/** A field's value as a short pill text: 'Auto', 'On', '7'. */
export function formatOptionValue(field) {
    if (field.value === null) {
        return field.nullLabel;
    }
    if (field.kind === 'toggle') {
        return field.value ? 'On' : 'Off';
    }
    if (field.description) {
        return field.description;
    }
    if (field.kind === 'custom') {
        return field.isDefault ? 'Standard' : 'Custom';
    }
    return String(field.value);
}

/** The next value for a number stepper, kept inside the field's range. */
export function stepValue(field, direction) {
    const start = field.value ?? field.min;
    const next = start + direction * field.step;
    return Math.min(field.max, Math.max(field.min, next));
}

// --- Invite -------------------------------------------------------------------

/**
 * The link friends open: the server's public URL (the tunnel) when GET /api/config gives one,
 * else this page's origin. '/r/<code>' is the room route.
 */
export function inviteUrl(code, { publicUrl, origin }) {
    const base = (publicUrl || origin).replace(/\/+$/, '');
    return `${base}/r/${code}`;
}

// Codes shorter than this read fine as one word.
const SPLIT_CODE_FROM_LENGTH = 6;

/**
 * 'ABCDEFGH' -> 'ABCD-EFGH': a long code in two halves is easier to read out loud or type from
 * a screen. Short codes ('K7Q4') are shown as they are.
 */
export function formatRoomCode(code) {
    if (code.length < SPLIT_CODE_FROM_LENGTH) {
        return code;
    }

    const half = Math.ceil(code.length / 2);
    return `${code.slice(0, half)}-${code.slice(half)}`;
}

/** "Mia's room", from the host member. */
export function roomTitle(room) {
    const host = room.members.find((member) => member.playerId === room.hostPlayerId);
    if (!host) {
        return 'Room';
    }
    return `${host.displayName}'s room`;
}
