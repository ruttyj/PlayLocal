// Avatars and seats: a player's initials on their colour, with ready, host, presence and turn
// marks. Seats are also flight anchors ('seat:<playerId>'), so cards going into a hidden zone
// fly to the player who owns it.
import { avatarColors } from '../tokens.js';
import { useZoneAnchor } from '../motion/ZoneTransitions.jsx';
import { TurnTimerRing } from './TurnTimerRing.jsx';

/** 'Mia' -> 'MI', 'Jo Ann' -> 'JA', '' -> '?' */
export function initialsOf(name) {
    const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
        return '?';
    }
    if (words.length === 1) {
        return words[0].slice(0, 2).toUpperCase();
    }
    return (words[0][0] + words[1][0]).toUpperCase();
}

/** The avatar colour for a seat number (1-based); seats past the palette wrap around. */
export function seatColor(seat) {
    const index = Math.max(0, (Number(seat) || 1) - 1) % avatarColors.length;
    return avatarColors[index];
}

/**
 * props: name, color, size ('sm' | 'md' | 'lg'), ready, offline, host,
 *   speaking (a ring while their voice is heard), voiceMuted (a crossed-out mic mark)
 */
export function Avatar({ name, color, size = 'md', ready = false, offline = false, host = false, speaking = false, voiceMuted = false }) {
    return (
        <span
            className="pk-avatar"
            data-size={size}
            data-offline={offline ? '' : undefined}
            data-speaking={speaking ? '' : undefined}
            style={{ '--av': color }}
            aria-hidden="true"
        >
            {initialsOf(name)}
            {host && <span className="pk-avatar__crown">♛</span>}
            {ready && <span className="pk-avatar__badge">✓</span>}
            {voiceMuted && <span className="pk-avatar__muted">✕</span>}
        </span>
    );
}

function seatDescription({ name, isMe, ready, offline, host, isTurn, speaking, voiceMuted }) {
    const parts = [isMe ? `${name} (you)` : name];
    if (host) {
        parts.push('host');
    }
    if (ready) {
        parts.push('ready');
    }
    if (offline) {
        parts.push('offline');
    }
    if (isTurn) {
        parts.push('their turn');
    }
    if (speaking) {
        parts.push('talking');
    }
    if (voiceMuted) {
        parts.push('voice muted');
    }
    return parts.join(', ');
}

/**
 * A player in a row of seats.
 * props:
 *   playerId      also the flight anchor id ('seat:<playerId>')
 *   name, color, ready, offline, host, isMe
 *   isTurn        draws the turn ring around the avatar
 *   turnProgress  0..1 of the turn time left (with isTurn); omitted = a full ring
 *   onTap?        makes the seat a button (the host's kick sheet)
 *   caption?      replaces the name under the avatar
 *   speaking, voiceMuted   voice chat marks on the avatar (see Avatar)
 */
export function Seat({
    playerId,
    name,
    color,
    ready = false,
    offline = false,
    host = false,
    isMe = false,
    isTurn = false,
    turnProgress,
    onTap,
    caption,
    size = 'md',
    speaking = false,
    voiceMuted = false,
}) {
    const anchorRef = useZoneAnchor(playerId === undefined ? undefined : `seat:${playerId}`);
    const avatar = (
        <Avatar name={name} color={color} size={size} ready={ready} offline={offline} host={host} speaking={speaking} voiceMuted={voiceMuted} />
    );
    const content = (
        <>
            {isTurn ? <TurnTimerRing progress={turnProgress ?? 1}>{avatar}</TurnTimerRing> : avatar}
            <span className="pk-seat__name">{caption ?? (isMe ? 'You' : name)}</span>
        </>
    );
    const label = seatDescription({ name, isMe, ready, offline, host, isTurn, speaking, voiceMuted });

    if (onTap) {
        return (
            <button type="button" ref={anchorRef} className="pk-seat" data-me={isMe ? '' : undefined} aria-label={label} onClick={onTap}>
                {content}
            </button>
        );
    }
    return (
        <div ref={anchorRef} className="pk-seat" data-me={isMe ? '' : undefined} aria-label={label} role="group">
            {content}
        </div>
    );
}
