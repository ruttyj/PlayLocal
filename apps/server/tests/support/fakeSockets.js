// A stand-in for a ws WebSocket, for driving RoomChannels and RealtimeServer.receive directly.
// It records every message sent to it, parsed.

export class FakeSocket {
    constructor(caller) {
        this.caller = caller;
        this.rooms = new Set();
        this.readyState = 1;
        this.sent = [];
    }

    send(raw) {
        this.sent.push(JSON.parse(raw));
    }

    /** The messages of this type sent so far. */
    sentOfType(type) {
        return this.sent.filter((message) => message.type === type);
    }

    /** The last message of this type, or undefined. */
    lastOfType(type) {
        return this.sentOfType(type).at(-1);
    }

    clear() {
        this.sent = [];
    }
}
