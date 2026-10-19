/**
 * Mock socket.io-client socket for Jest: records emitted events and lets
 * tests trigger inbound events. Satisfies the VoxSocket surface.
 */
class MockSocket {
  constructor(id = 'mock-socket-id') {
    this.id = id;
    this.emitted = []; // [{ event, payload }]
    this._handlers = new Map();
    // Server answers for events emitted with a callback (join is acked).
    this.ackResponses = { join: { ok: true } };
  }
  on(event, listener) {
    if (!this._handlers.has(event)) this._handlers.set(event, new Set());
    this._handlers.get(event).add(listener);
  }
  off(event, listener) {
    const set = this._handlers.get(event);
    if (!set) return;
    if (listener) set.delete(listener);
    else set.clear();
  }
  emit(event, ...args) {
    this.emitted.push({ event, payload: args[0] });
    const cb = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : undefined;
    const res = this.ackResponses[event];
    if (cb && res !== undefined) cb(res);
  }
  /** Simulate an inbound event from the server. */
  trigger(event, payload) {
    const set = this._handlers.get(event);
    if (set) {
      for (const fn of [...set]) fn(payload);
    }
  }
  emittedEvents(event) {
    return this.emitted.filter((e) => e.event === event).map((e) => e.payload);
  }
  listenerCount(event) {
    return this._handlers.get(event)?.size ?? 0;
  }
}

function io() {
  return new MockSocket();
}

module.exports = { MockSocket, io };
module.exports.default = io;
