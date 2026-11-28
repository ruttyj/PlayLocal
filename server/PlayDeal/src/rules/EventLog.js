// Collects what one command changed, in order (E1). dispatch flushes it into the result.
class EventLog {
    constructor() {
        this._events = [];
    }

    // data's fields are spread onto the event: emit('cardMoved', { cardId: 3 })
    // records { type: 'cardMoved', cardId: 3 }.
    emit(type, data) {
        this._events.push({ type, ...data });
    }

    // Returns the events so far and starts a fresh list.
    flush() {
        const events = this._events;
        this._events = [];
        return events;
    }
}

module.exports = EventLog;
