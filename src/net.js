import { Peer } from 'peerjs';
import { MOVES, commitment, randomId } from './rules.js';

// The room's creator runs the Room and every guest connects to them.
// A link is { send(msg), close() }.

const PREFIX = 'stone-paper-scissors-';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alike characters
const PING_MS = 2000;
const DEAD_MS = 9000;

const newCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => ALPHABET[b % ALPHABET.length]).join('');

const env = import.meta.env;
// Defaults to PeerJS's free public server; set VITE_PEER_HOST to use your own.
const peerOptions = env.VITE_PEER_HOST
  ? { host: env.VITE_PEER_HOST, port: Number(env.VITE_PEER_PORT || 443), path: env.VITE_PEER_PATH || '/', secure: env.VITE_PEER_SECURE !== 'false' }
  : {};

function clientId() {
  let id = sessionStorage.getItem('cid');
  if (!id) sessionStorage.setItem('cid', (id = randomId(8)));
  return id;
}

/** Wraps a data connection with heartbeats, so a vanished phone is noticed quickly. */
function monitor(conn, h, onLost) {
  let seen = Date.now();
  let last = Date.now();
  let done = false;
  const end = () => {
    if (done) return;
    done = true;
    clearInterval(timer);
    conn.close();
    onLost();
  };
  const timer = setInterval(() => {
    const now = Date.now();
    // If this tab itself was frozen, give the other side a fresh grace period.
    if (now - last > PING_MS * 2) seen = now;
    last = now;
    if (now - seen > DEAD_MS) return end();
    if (conn.open) conn.send({ t: 'ping' });
  }, PING_MS);
  conn.on('data', (m) => {
    if (done) return;
    seen = Date.now();
    if (m && typeof m === 'object' && m.t !== 'ping') h.message(m);
  });
  conn.on('close', end);
  conn.on('error', end);
  return {
    send: (m) => conn.open && conn.send(m),
    drop() { done = true; clearInterval(timer); conn.close(); },
  };
}

/** Puts `room` online. Calls h.ready(code) once it can be joined. */
export function hostRoom(room, h) {
  let code = newCode();
  let peer, closed = false, registered = false;
  const wires = new Map(); // client id -> its current connection

  function start() {
    peer = new Peer(PREFIX + code, peerOptions);
    peer.on('open', () => { registered = true; h.ready(code); });
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id' && !registered) code = newCode();
      else if (e.type === 'browser-incompatible') h.fatal('This browser does not support peer-to-peer play.');
      else if (!registered) h.status("Can't reach the matchmaking server. Retrying…");
    });
    peer.on('connection', (conn) => {
      const cid = String(conn.metadata?.cid || '');
      conn.on('open', () => {
        if (closed || !cid) return conn.close();
        let seat = null;
        const wire = monitor(conn, {
          message(m) {
            if (seat) return seat.message(m);
            if (m.t !== 'hello') return;
            seat = room.join(cid, m.name, wire.send);
            if (!seat) {
              wire.send({ t: 'full' });
              return setTimeout(wire.drop, 500);
            }
            const old = wires.get(cid);
            if (old) {
              // After a reload nobody hears this. A second tab is told, or the two would push each other out for ever.
              old.send({ t: 'moved' });
              setTimeout(old.drop, 500);
            }
            wires.set(cid, wire);
          },
        }, () => {
          if (wires.get(cid) === wire) wires.delete(cid);
          seat?.lost();
        });
      });
    });
  }
  start();
  // Phones drop the signalling socket whenever the tab is in the background.
  const keep = () => {
    if (closed) return;
    if (peer.destroyed) start();
    else if (peer.disconnected) peer.reconnect();
  };
  const timer = setInterval(keep, 2500);
  document.addEventListener('visibilitychange', keep);
  return {
    close() {
      closed = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', keep);
      setTimeout(() => peer.destroy(), 200);
    },
  };
}

export function joinRoom(code, h) {
  let peer, live = null, pending = null, pendingAt = 0, closed = false;

  function start() {
    peer = new Peer(peerOptions);
    peer.on('open', dial);
    peer.on('error', (e) => {
      if (closed) return;
      pending = null;
      if (e.type === 'browser-incompatible') h.fatal('This browser does not support peer-to-peer play.');
      else if (e.type === 'peer-unavailable') h.status(`Looking for room ${code}. Is your friend's page still open?`);
      else if (!live) h.status('Connection trouble. Retrying…');
    });
  }
  function dial() {
    if (closed || live || pending || !peer.open) return;
    const conn = (pending = peer.connect(PREFIX + code, { reliable: true, serialization: 'json', metadata: { cid: clientId() } }));
    pendingAt = Date.now();
    conn.on('open', () => {
      if (closed || pending !== conn) return conn.close();
      pending = null;
      live = monitor(conn, h, () => { live = null; if (!closed) h.lost(); });
      h.open();
    });
    conn.on('close', () => { if (pending === conn) pending = null; });
  }
  start();
  const keep = () => {
    if (closed || live) return;
    if (pending && Date.now() - pendingAt > 12000) {
      const stale = pending;
      pending = null;
      stale.close();
      h.status('Still trying to connect. A different network may help.');
    }
    if (peer.destroyed) start();
    else if (peer.disconnected) peer.reconnect();
    else dial();
  };
  const timer = setInterval(keep, 2500);
  return {
    send: (m) => live?.send(m),
    close() {
      closed = true;
      clearInterval(timer);
      live?.send({ t: 'bye' });
      setTimeout(() => peer.destroy(), 200);
    },
  };
}

/** A seat in a room running in this same page. */
export function localSeat(room, cid, name, h) {
  let seat;
  let closed = false;
  const later = (fn) => setTimeout(() => !closed && fn(), 0);
  later(() => { seat = room.join(cid, name, (m) => later(() => h.message(m))); });
  return { send: (m) => later(() => seat?.message(m)), close() { closed = true; } };
}

/** Computer opponent: an ordinary player that picks at random. */
export function addBot(room) {
  let id, rid = 0, mine;
  const link = localSeat(room, 'bot', 'Computer', {
    async message(m) {
      if (m.t === 'state') {
        id = m.you;
        if (m.phase !== 'pick' || m.rid === rid) return;
        rid = m.rid;
        const move = MOVES[crypto.getRandomValues(new Uint32Array(1))[0] % 3];
        mine = { rid, move, nonce: randomId() };
        const hash = await commitment(id, rid, move, mine.nonce);
        setTimeout(() => link.send({ t: 'commit', rid: m.rid, hash }), 600);
      } else if (m.t === 'lock') link.send({ t: 'reveal', ...mine });
      else if (m.t === 'result') link.send({ t: 'next', rid: m.rid, idle: true }); // never keeps anyone waiting
    },
  });
  return link;
}
