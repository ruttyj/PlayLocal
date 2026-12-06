// Voice chat (docs/plans/voice-chat/voice-chat-design.md):
//   rooms.voice_enabled       the host's choice: 1 on, 0 off, NULL follows the game's default
//   room_members.voice_muted  1 while the host has muted the member for the whole room; the row
//                             goes when they leave, so a host mute lasts as long as membership
// Who is in voice right now is not stored: it lives with the sockets (VoiceService).

export function up(db) {
    db.exec(`
        ALTER TABLE rooms ADD COLUMN voice_enabled INTEGER;
        ALTER TABLE room_members ADD COLUMN voice_muted INTEGER NOT NULL DEFAULT 0;
    `);
}
