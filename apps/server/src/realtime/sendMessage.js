// The one way a server message goes out on a socket: as JSON, and only while the socket is open
// (a socket closing mid-publish is normal, not an error).

// WebSocket.OPEN; written out so fake sockets in tests need nothing from ws.
const OPEN = 1;

export function sendMessage(socket, message) {
    if (socket.readyState !== OPEN) {
        return;
    }
    socket.send(JSON.stringify(message));
}
