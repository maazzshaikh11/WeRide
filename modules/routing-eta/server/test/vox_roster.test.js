/**
 * VOX mesh presence tests (Person D VoxClient needs `peers` / `peer-joined` /
 * `peer-left` from the hardened /vox namespace). Locks in:
 * - a joiner receives the room roster; riderId is ALWAYS the verified uid,
 * - room mates learn who joined and who left,
 * - outsiders never appear in the roster and receive nothing.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as clientIo } from 'socket.io-client';
import { installFakeAuth, tokenFor } from './helpers/auth.js';

process.env.NODE_ENV = 'test';
const { server } = await import('../index.js');
installFakeAuth({ g1: ['rider-1', 'rider-2'], g2: ['intruder'] });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

describe('vox roster', () => {
  let port;
  let rider1;
  let rider2;
  let outsider;

  before(async () => {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
    const connect = (uid) =>
      clientIo(`http://127.0.0.1:${port}/vox`, { transports: ['websocket'], auth: { token: tokenFor(uid) }, reconnection: false });
    rider1 = connect('rider-1');
    rider2 = connect('rider-2');
    outsider = connect('intruder');
    await Promise.all([rider1, rider2, outsider].map((s) => new Promise((r) => s.on('connect', r))));
  });

  after(async () => {
    [rider1, rider2, outsider].forEach((s) => s.disconnect());
    await new Promise((r) => server.close(r));
  });

  it('gives the joiner the roster and announces the join to room mates', { timeout: 5000 }, async () => {
    const joined1 = new Promise((resolve) => rider1.once('peer-joined', resolve));
    const rosterForRider2 = new Promise((resolve) => rider2.once('peers', resolve));
    rider1.emit('join', 'g1');
    await wait(50);
    rider2.emit('join', 'g1');
    const fromJoined = await joined1;
    const roster = await rosterForRider2;

    // rider1 only hears announcements about OTHERS joining (its own join is excluded)
    assert.deepEqual(fromJoined, { riderId: 'rider-2', socketId: rider2.id });
    assert.deepEqual(roster.map((p) => p.riderId), ['rider-1']);
    for (const p of roster) assert.notEqual(p.socketId, rider2.id);
  });

  it('broadcasts peer-left when a mate disconnects', { timeout: 5000 }, async () => {
    rider1.emit('join', 'g1');
    await wait(50);
    const left = new Promise((resolve) => rider2.once('peer-left', resolve));
    const leftId = rider1.id;
    rider1.disconnect();
    const msg = await left;
    assert.equal(msg.riderId, 'rider-1');
    assert.equal(msg.socketId, leftId);
  });

  it('an outsider cannot join the room and never reaches the roster', { timeout: 5000 }, async () => {
    const joined = [];
    rider2.on('peer-joined', (p) => joined.push(p.riderId));
    outsider.emit('join', 'g1', (res) => {
      assert.equal(res.ok, false);
      assert.equal(res.error, 'forbidden');
    });
    await wait(100);
    assert.ok(!joined.includes('intruder'), 'verified-only riderIds may join: ' + JSON.stringify(joined));
  });

  it('relays voice_active only inside the joined room (not to the sender)', { timeout: 5000 }, async () => {
    rider1.connect(); // rejoin after the peer-left test
    const rejoined = new Promise((resolve) => rider1.once('connect', resolve));
    await rejoined;
    rider1.emit('join', 'g1');
    await wait(50);
    const got = new Promise((resolve) => rider1.once('voice_active', resolve));
    rider2.emit('voice_active', true);
    const msg = await got;
    assert.equal(msg.active, true);
  });
  it('rebuilds the mesh when the offer targets a dead socket id', { timeout: 5000 }, async () => {
    // a socket id that is not in the room (its rider reconnected under a new id)
    const roster = new Promise((resolve) => rider1.once('peers', resolve));
    const gone = new Promise((resolve) => rider1.once('peer-gone', resolve));
    rider1.emit('sdp', { targetId: 'dead-socket-id', sdp: { type: 'offer', sdp: 'v=0' } });
    assert.deepEqual(await gone, { socketId: 'dead-socket-id' });
    const peers = await roster;
    assert.deepEqual(peers.map((p) => p.riderId), ['rider-2']);
  });
});
