// The address a raw request (such as a WebSocket upgrade, which never reaches Express) came
// from, worked out the way Express works out req.ip.

/** The addresses in an X-Forwarded-For header, leftmost (the original client) first. */
function forwardedAddresses(header) {
    if (typeof header !== 'string') {
        return [];
    }

    const addresses = [];
    for (const part of header.split(',')) {
        const address = part.trim();
        if (address !== '') {
            addresses.push(address);
        }
    }
    return addresses;
}

/**
 * The client's address: the socket's peer, unless that peer is a trusted proxy, in which case
 * X-Forwarded-For is read from the right for as long as each hop is trusted. Behind cloudflared
 * on 127.0.0.1 that is the address cloudflared added; straight from the LAN it is the peer
 * itself, whatever the header says. `isTrustedProxy(address, hopIndex)` is Express's compiled
 * 'trust proxy fn', so both agree on who is trusted.
 */
export function clientAddress(request, isTrustedProxy) {
    const forwarded = forwardedAddresses(request.headers['x-forwarded-for']);
    let address = request.socket.remoteAddress;
    let hopIndex = 0;
    while (forwarded.length > 0 && isTrustedProxy(address, hopIndex)) {
        address = forwarded.pop();
        hopIndex += 1;
    }
    return address;
}
