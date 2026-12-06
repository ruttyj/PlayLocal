// PlayDeal's sounds and its rows in the F2 cue table. The sounds are the original PlayDeal's,
// trimmed and re-encoded (sounds/); each keeps the level and speed it had there.
//
// PLAYDEAL_EVENT_CUES replace the shell's rows of the same type (registry.js `cues`), so a card
// banked rings the till instead of the shell's generic flick. PLAYDEAL_MOMENT_CUES play with the
// table's big moments (useTableStory).
import { registerSounds } from '@play/ui-kit';
import { indexCards, isBuilding } from './model/cards.js';
import birthdayUrl from './sounds/birthday.mp3';
import buildUrl from './sounds/build.mp3';
import buttonClickUrl from './sounds/button-click.mp3';
import buttonDeniedUrl from './sounds/button-denied.mp3';
import buttonHoverUrl from './sounds/button-hover.mp3';
import cashUrl from './sounds/cash.mp3';
import endTurnUrl from './sounds/end-turn.mp3';
import evilLaughUrl from './sounds/evil-laugh.mp3';
import hmmUrl from './sounds/hmm.mp3';
import knockUrl from './sounds/knock.mp3';
import newRequestUrl from './sounds/new-request.mp3';
import playCardUrl from './sounds/play-card.mp3';
import shuffleUrl from './sounds/shuffle.mp3';
import stealPropertyUrl from './sounds/steal-property.mp3';
import yourTurnUrl from './sounds/your-turn.mp3';

// --- Sounds ----------------------------------------------------------------------

export const Sound = {
    YOUR_TURN: 'pd.yourTurn',
    END_TURN: 'pd.endTurn',
    DRAW: 'pd.draw',
    THEY_DRAW: 'pd.theyDraw',
    PLAY_CARD: 'pd.playCard',
    CASH: 'pd.cash',
    BUILD: 'pd.build',
    SHUFFLE: 'pd.shuffle',
    NEW_REQUEST: 'pd.newRequest',
    KNOCK: 'pd.knock',
    BIRTHDAY: 'pd.birthday',
    HMM: 'pd.hmm',
    STEAL_PROPERTY: 'pd.stealProperty',
    EVIL_LAUGH: 'pd.evilLaugh',
    QUIET_EVIL_LAUGH: 'pd.quietEvilLaugh',
    BUTTON_CLICK: 'pd.buttonClick',
    BUTTON_HOVER: 'pd.buttonHover',
    BUTTON_DENIED: 'pd.buttonDenied',
};

registerSounds({
    [Sound.YOUR_TURN]: { src: yourTurnUrl, volume: 0.5 },
    [Sound.END_TURN]: { src: endTurnUrl, volume: 0.5 },
    [Sound.DRAW]: { src: playCardUrl, volume: 0.5, rate: 1.5 },
    [Sound.THEY_DRAW]: { src: playCardUrl, volume: 0.2, rate: 1.5 },
    [Sound.PLAY_CARD]: { src: playCardUrl, volume: 0.5, rate: 1.5 },
    [Sound.CASH]: { src: cashUrl, volume: 0.5, rate: 1.2 },
    [Sound.BUILD]: { src: buildUrl, volume: 0.1 },
    [Sound.SHUFFLE]: { src: shuffleUrl, volume: 0.5 },
    [Sound.NEW_REQUEST]: { src: newRequestUrl, volume: 0.5 },
    [Sound.KNOCK]: { src: knockUrl, volume: 0.5 },
    [Sound.BIRTHDAY]: { src: birthdayUrl, volume: 0.2 },
    [Sound.HMM]: { src: hmmUrl, volume: 0.1 },
    [Sound.STEAL_PROPERTY]: { src: stealPropertyUrl, volume: 0.5 },
    [Sound.EVIL_LAUGH]: { src: evilLaughUrl, volume: 0.5, rate: 1.2 },
    [Sound.QUIET_EVIL_LAUGH]: { src: evilLaughUrl, volume: 0.05, rate: 1.2 },
    [Sound.BUTTON_CLICK]: { src: buttonClickUrl, volume: 0.1 },
    [Sound.BUTTON_HOVER]: { src: buttonHoverUrl, volume: 0.1 },
    [Sound.BUTTON_DENIED]: { src: buttonDeniedUrl, volume: 0.3 },
});

// --- Cards moving ------------------------------------------------------------------

/** 'bank' for 'bank:2', 'deck' for 'deck'; null for no zone (a card first placed). */
function zoneKindOf(zoneId) {
    if (!zoneId) {
        return null;
    }
    return zoneId.split(':')[0];
}

function isBuildingCard(view, cardId) {
    if (!view || cardId === null) {
        return false;
    }
    const entry = indexCards(view).get(cardId);
    return Boolean(entry) && isBuilding(view, entry.card);
}

// cardMoved: { cardId, from, to }; cardId is null for a card the viewer can't see.
function cardMovedSound(event, viewerId, view) {
    const from = zoneKindOf(event.from);
    const to = zoneKindOf(event.to);

    if (from === 'deck') {
        const isMyDraw = event.to === `hand:${viewerId}`;
        return isMyDraw ? Sound.DRAW : Sound.THEY_DRAW;
    }
    // Banking money and paying a debt both ring the till.
    if (to === 'bank' || to === 'pending') {
        return Sound.CASH;
    }
    if (to === 'collection') {
        return isBuildingCard(view, event.cardId) ? Sound.BUILD : Sound.PLAY_CARD;
    }
    // A card played or discarded from a hand; the active pile being cleared away stays quiet.
    if (from === 'hand') {
        return Sound.PLAY_CARD;
    }
    return null;
}

// --- Requests --------------------------------------------------------------------

function sourceCardDefinition(view, sourceCardId) {
    if (!view) {
        return null;
    }
    const entry = indexCards(view).get(sourceCardId);
    if (!entry) {
        return null;
    }
    return view.definitions[entry.card.key];
}

// A payment request: rent names the district it is charged on; of the rest, a card that asks
// every player (Block Party) gets the trumpets and one aimed at one player (Debt Call) knocks.
function payRequestSound(event, isTarget, view) {
    if (event.payload?.collectionId !== undefined) {
        return Sound.NEW_REQUEST;
    }
    const definition = sourceCardDefinition(view, event.sourceCardId);
    if (definition?.ability?.target === 'all') {
        return Sound.BIRTHDAY;
    }
    return isTarget ? Sound.KNOCK : Sound.NEW_REQUEST;
}

// requestOpened: { kind, authorId, targetId, sourceCardId, payload }. Everyone hears a request
// open; the player it is aimed at hears what is coming for them.
function requestOpenedSound(event, viewerId, view) {
    const isTarget = event.targetId === viewerId;
    if (event.kind === 'stealCollection') {
        return isTarget ? Sound.EVIL_LAUGH : Sound.QUIET_EVIL_LAUGH;
    }
    if (event.kind === 'swapProperty') {
        return isTarget ? Sound.HMM : Sound.NEW_REQUEST;
    }
    if (event.kind === 'stealProperty') {
        return isTarget ? Sound.STEAL_PROPERTY : Sound.NEW_REQUEST;
    }
    return payRequestSound(event, isTarget, view);
}

function requestOpenedHaptic(event, viewerId) {
    if (event.targetId === viewerId) {
        return [40];
    }
    return null;
}

// --- Cue tables ------------------------------------------------------------------

export const PLAYDEAL_EVENT_CUES = {
    turnStarted: { who: 'self', haptic: [20, 40, 20], sound: Sound.YOUR_TURN },
    gameStarted: { who: 'all', haptic: null, sound: Sound.SHUFFLE },
    cardMoved: { who: 'all', haptic: null, sound: cardMovedSound },
    wildFlipped: { who: 'all', haptic: null, sound: Sound.PLAY_CARD },
    requestOpened: { who: 'all', haptic: requestOpenedHaptic, sound: requestOpenedSound },
};

// Each moment is played as a made-up event of its kind.
export const PLAYDEAL_MOMENT_CUES = {
    pdWin: { who: 'all', haptic: [30, 60, 30, 60, 80], sound: 'fanfare' },
    pdTakeover: { who: 'all', haptic: [60, 40, 60], sound: 'alert' },
    pdSet: { who: 'all', haptic: [20, 40, 20], sound: 'chime' },
    pdNope: { who: 'all', haptic: [15, 30, 15], sound: 'thud' },
};
