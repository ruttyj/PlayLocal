# Voice chat design (PlayFlip first, generic across games)

Voice chat lets players in a room hear each other. You hear the shout when someone busts in PlayFlip. Each phone connects straight to every other phone over WebRTC (a **voice mesh**), audio only. The connection setup messages (**signaling**) travel over the existing `/api/realtime` WebSocket. STUN finds a route by default, and the host can configure a TURN relay as an option. Voice belongs to the room, so it lives in the web shell and not in any game. A game turns it on with a single `voice` flag in its web plugin, and the host can switch it on or off for the room in the lobby. Every player can mute their own mic, deafen, and **locally mute** anyone. The host can **host-mute** a player for the whole room. There is no visual for this design.

## Terms

- **voice mesh**: WebRTC audio in which every phone connects directly to every other phone. The server only relays signaling. *Avoid:* call, conference server.
- **signaling**: the offer, answer and ICE-candidate messages that peers swap to set up a WebRTC connection. They travel over the existing realtime WebSocket. *Avoid:* handshake.
- **local mute**: silencing a player on your own device only. Nobody else is affected. *Avoid:* block.
- **host mute**: the host silencing a player for the whole room. It is recorded in the `RoomView`. *Avoid:* ban, server mute.

## Why

> Plan adding voice chat to the PlayFlip game but make it generic where it's easy to add to other games if so desired. I would like to hear other people's reactions when they draw but make sure we have the ability to turn off audio or mute someone being obnoxious.

## Locked decisions

### 1. Media topology: peer-to-peer voice mesh

| Option | UX | Correctness | Risk | Cost |
|---|---|---|---|---|
| **A. Peer-to-peer mesh WebRTC, signaling over `/api/realtime`** | **good** | **good** | **mixed** | **good** |
| B. SFU on the host PC (LiveKit / mediasoup) | mixed | mixed | poor | good |
| C. Hosted service (LiveKit Cloud, Daily, Agora) | good | mixed | mixed | poor |

**Decision: A.** It is audio only and a room holds at most 8 players. At 8 players each phone sends 7 Opus streams of about 30 kbps, roughly 200 kbps up, which phones handle well. It needs no new server and no account, and signaling uses the WebSocket the app already has. The weakest axis is risk: phones on strict NATs, which are common on cellular, may fail to connect peer to peer without a TURN relay (see decision 3).

Rejected:
- **B. SFU on the host PC.** The Cloudflare quick tunnel carries only HTTP and WebSocket traffic, so an SFU would need UDP ports forwarded on the host's router. That is setup a casual host should not need.
- **C. Hosted service.** It adds an account, API keys, a recurring bill, and a third party carrying players' audio.

### 2. Voice lives at room level; games opt in with a flag; the host can toggle it

| Option | UX | Correctness | Risk | Cost |
|---|---|---|---|---|
| **A. Room level, game flag plus host toggle** | **good** | **good** | **good** | **good** |
| B. Room level, always on for every game | mixed | good | mixed | good |
| C. Table level: each game mounts voice itself | poor | mixed | mixed | mixed |

**Decision: A.** Voice lives in the shell (TopBar, room store) and survives lobby → match → results → rematch without reconnecting. Each game's web plugin (`apps/web/src/games/registry.js`) declares `voice: true/false` as its default. The host can flip a "Voice chat" room option in the lobby. Turning voice on for another game takes one line. This option is best on every axis. Its only extra cost is one room option carried through the protocol.

Rejected:
- **B. Always on.** There is no per-game default and no room-wide off switch.
- **C. Table level.** Every match would reconnect, every game would duplicate the wiring, and it fails the "generic" goal.

### 3. NAT traversal: STUN by default, optional TURN configured by the host

| Option | UX | Correctness | Risk | Cost |
|---|---|---|---|---|
| A. STUN only | mixed | mixed | mixed | good |
| **B. STUN by default, optional host-configured TURN** | **good** | **good** | **good** | **mixed** |
| C. TURN required out of the box | good | good | mixed | poor |
| D. Self-hosted coturn on the host PC | poor | mixed | poor | good |

**Decision: B.** It works with no setup in the common case: everyone on the same Wi-Fi or behind friendly home NATs. It also leaves a clean place to plug in a TURN provider if friends on cellular can't connect. The weakest axis is cost: once TURN is configured, relayed traffic may count against a provider's bill, although audio volumes are small. Pair it with a visible "couldn't connect" state for each peer so that failures aren't silent.

Rejected:
- **A. STUN only.** Some cellular players would never connect, and there would be no fix.
- **C. TURN required.** It ties every install to an account and an API key before anyone can talk.
- **D. coturn on the host PC.** It needs router port forwarding, the same blocker as the SFU option.

### 4. Host moderation: host mute plus local mute

| Option | UX | Correctness | Risk | Cost |
|---|---|---|---|---|
| **A. Host mute plus local mute** | **good** | **good** | **good** | **good** |
| B. Local mute only, plus the existing kick | mixed | good | mixed | good |
| C. Host mute plus vote-mute | mixed | mixed | mixed | good |

**Decision: A.** Add host-only `voiceMute` / `voiceUnmute` room actions that run through `RoomActionRunner` like `kick`. The server records the mute on the room member in the `RoomView`. Every listening client drops that player's audio. The muted player's own client stops sending and shows "Muted by host". A tampered client could keep sending, but no honest client would play the audio. This option is best on every axis for a friends-only game.

Rejected:
- **B. Local mute only.** Every player has to mute the offender separately, and the host's only room-wide tool is kicking a friend.
- **C. Vote-mute.** It adds UI and edge cases (ties, 2-player rooms) for a problem the host already solves.

## Routine choices

- **TURN configuration (Q6 → A):** the server reads the ICE servers and the TURN provider key from env vars at boot, for example `VOICE_ICE_SERVERS`, so the dev server works without the launcher. The desktop launcher shows the same setting as a field and passes it through as env. Clients fetch short-lived TURN credentials from the server when they join voice; long-lived secrets never reach the browser.
- **Talk mode (Q7 → A):** open mic. The player opts in once with a "Join voice (mic on)" button, which is needed anyway because browsers ask for mic permission only after a tap. The mic is live after joining. `getUserMedia` constraints turn on echo cancellation, noise suppression and auto gain. Push-to-talk was rejected because it misses spontaneous reactions.
- **Personal controls (Q3 → A, B, C):** mute my mic; deafen, which turns all incoming voice off and also mutes my mic; local mute of a specific player from their seat or the player list. A per-player volume slider is left out of v1 (fiddly on phones, and the hardware volume rocker exists).
- **Voice controls placement (Q9 → A):** a separate voice button in the TopBar next to `SoundButton`. Tapping it joins voice, and after that it shows mic state. A long press, or a small sheet, holds deafen and the per-player mute list. The game-sound mute (ui-kit feedback settings) stays independent of voice.
- **Speaking indicators (Q10 → A):** the shell exposes `useVoice()` → `{ speakingIds, mutedIds, hostMutedIds }`. The speaking state comes from a local audio-level check on each incoming stream. PlayFlip's `PlayerLines` rings the line of the player who is speaking and shows a muted icon. Games that don't use the hook get indicators in the shell's player list.
- **What the device remembers (Q11 → A):** local mutes are stored per `playerId` in localStorage and apply across rooms. Mic and deafen reset on every join (mic on). Host mutes belong to the room, not the device.
- **Host mute lifetime (Q12 → A):** a host mute lasts until the host unmutes the player or the player leaves the room. It survives rematch, back-to-lobby and reconnects, because membership persists through reconnects. A fresh join starts unmuted. The host can kick a player who keeps rejoining.
- **Testing (Q8 → A):** server unit tests cover signaling relay rules (only between members of the same room, sender identity stamped by the server) and the voice mute actions (host-only, `RoomView` reflects them). Client unit tests cover the voice store: mute and deafen state, persistence of local mutes, dropping host-muted peers. One Playwright e2e uses Chromium's `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`: two pages join voice and connect, then a local mute and a host mute each silence the expected peer. Real phones on cellular get a manual check.

## Verified facts

These come from the repository as of 2026-12-05.

- The host runs the server on their own PC. The desktop launcher shares it through a Cloudflare quick tunnel, which carries only HTTPS and WSS (`docs/architecture/01-overview.md`, `08-desktop-launcher.md`). The server listens on loopback only.
- Players use phone browsers and install nothing. The tunnel URL is HTTPS, so `getUserMedia` is allowed. The host's own browser uses `http://localhost`, which also counts as a secure context.
- Each client already opens one WebSocket at `/api/realtime`. Client messages are `ping`, `subscribe`, `unsubscribe`, `action` and `command`, validated by `@play/protocol` (`docs/architecture/06-protocol.md`). Signaling will need a new client message type and a new server message type, plus validators.
- Room actions (`ROOM_ACTION` in `packages/protocol`) include a host-only `kick`. They all go through `RoomActionRunner`, and every change publishes a full `RoomView` snapshot.
- PlayFlip seats 2–8 players (`games/playflip/src/playFlip.js`).
- `apps/web/src/components/SoundButton.jsx` mutes game sound effects through ui-kit `updateFeedbackSettings({ muted })`.
- Web game plugins are registered in `apps/web/src/games/registry.js` (`GAME_PLUGINS`). The voice flag belongs there.
- The client never imports `@play/core` or game packages. Voice is a shell and protocol feature, so this boundary holds.

## Risks

- **Connection failures on cellular without TURN.** Some peer pairs won't connect until the host configures a TURN relay. Mitigation: show a clear "voice unavailable with X" state for each peer, and document how to set up TURN.
- **Client-enforced host mute.** A modified client can still send audio. Every honest listener drops it, so in practice this is harmless.
- **Uplink and battery at 8 players.** Seven upstream Opus streams are fine on Wi-Fi and LTE, but they add battery drain over long sessions. Keep the bitrate modest; mono speech at 24–32 kbps is enough.
- **Echo or feedback when phones sit in the same physical room.** Browser echo cancellation helps but doesn't fully fix speakerphone loops between nearby phones. Deafen and local mute are the escape hatches.
- **Mobile autoplay and backgrounding.** iOS Safari may suspend audio when the tab goes to the background or the screen locks. Remote audio must start from a user gesture (the join tap). Expect a rejoin after the phone returns from the background.
- **Narrow TopBar.** The extra icon competes for space on small phones.

## Deferred

None.

## Open threads

None. Every question was settled by accepting the recommendation.
