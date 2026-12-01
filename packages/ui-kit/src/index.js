// The public API of @play/ui-kit. See ../README.md for what each piece is for. Import the styles
// once in the app: `import '@play/ui-kit/styles.css'`.

// Tokens
export {
    surface,
    gameAccent,
    status,
    text,
    paper,
    hairline,
    avatarColors,
    fonts,
    typeScale,
    spacing,
    radii,
    elevation,
    cardWidths,
    accentFor,
    accentVariables,
    colorVariables,
    hexToRgbChannels,
} from './tokens.js';

// Components
export { Card, CARD_SIZES, describeFace } from './components/Card.jsx';
export { Pile } from './components/Pile.jsx';
export { Hand, fanLayout } from './components/Hand.jsx';
export { Zone } from './components/Zone.jsx';
export { Avatar, Seat, initialsOf, seatColor } from './components/Seat.jsx';
export { TurnTimerRing, remainingFraction } from './components/TurnTimerRing.jsx';
export { Sheet } from './components/Sheet.jsx';
export { GameTheme } from './components/GameTheme.jsx';

// Motion
export { MOTION_PRESETS, transitions, variants, useIsMotionReduced, useMotionPreset } from './motion/presets.js';
export { planFlights, ownerOf } from './motion/planFlights.js';
export { ZoneTransitionProvider, useZoneAnchor, useZoneTransitions } from './motion/ZoneTransitions.jsx';

// Feedback
export { SHELL_CUES, cueFor, playCue, playCuesFor, playSound, vibrate } from './feedback/cues.js';
export {
    DEFAULT_FEEDBACK_SETTINGS,
    getFeedbackSettings,
    updateFeedbackSettings,
    useFeedbackSettings,
} from './feedback/settings.js';
