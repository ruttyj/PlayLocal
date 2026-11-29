// A response window: one player asking another for something, with the match waiting until
// it is answered. A card that charges every opponent opens one per target; a card that makes
// its drawer pick a victim opens one on the drawer, who answers by choosing.
//
// A contestable request can be contested back and forth (a card that cancels a demand, which
// can itself be cancelled): each contest passes the answer to the other side, and accepting
// settles it by how many contests were made. Which commands answer a request is the game's
// business (its guards and legalActions); the request says who must answer and how it stands.

const RequestStatus = Object.freeze({
    OPEN: 'open',           // waiting on whoever whoMustRespond() names
    CANCELLED: 'cancelled', // the author accepted a contest: nothing happens
    AGREED: 'agreed',       // accepted: the game carries it out, then closes it
    CLOSED: 'closed',       // carried out
    EXPIRED: 'expired',     // ended unanswered (the game closed the window, e.g. the round ended)
});

class Request {
    // kind: the game's name for what is asked, e.g. 'payValue'. authorId: who asks. targetId:
    // who answers first (the author too, when the author must choose something). payload: plain
    // data the kind needs. contestable: whether the answer can be contested.
    constructor({ id, kind, authorId, targetId, payload = {}, contestable = false }) {
        this.id = id;
        this.kind = kind;
        this.authorId = authorId;
        this.targetId = targetId;
        this.payload = payload;
        this.contestable = contestable;
        this.contests = []; // ids of the players who contested, in order
        this.status = RequestStatus.OPEN;
    }

    // The target answers first; each contest passes the answer to the other side.
    // null once the request is no longer open.
    whoMustRespond() {
        if (this.status !== RequestStatus.OPEN) {
            return null;
        }

        const contestCountIsEven = this.contests.length % 2 === 0;
        if (contestCountIsEven) {
            return this.targetId;
        }
        return this.authorId;
    }

    contest(playerId) {
        this.contests.push(playerId);
    }

    // Whoever must respond accepts where things stand. An odd number of contests means the
    // target's last contest stands (cancelled); an even number means the request goes ahead.
    accept() {
        const contestCountIsOdd = this.contests.length % 2 === 1;
        if (contestCountIsOdd) {
            this.status = RequestStatus.CANCELLED;
        } else {
            this.status = RequestStatus.AGREED;
        }
    }

    // Ends an open request without an answer.
    expire() {
        this.status = RequestStatus.EXPIRED;
    }

    // Open, or agreed with something still to carry out: either way the match waits on it.
    isUnresolved() {
        return this.status === RequestStatus.OPEN || this.status === RequestStatus.AGREED;
    }

    // Called once an agreed request has been carried out.
    close() {
        this.status = RequestStatus.CLOSED;
    }
}

export default Request;
export { RequestStatus };
