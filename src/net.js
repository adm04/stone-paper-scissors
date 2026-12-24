import { Peer } from 'peerjs';
import { MOVES, commitment, randomId } from './rules.js';

// Every transport has the same shape: { send(msg), close() } and reports through
// handlers: { ready, open, message, lost, full, status, fatal }.

const PREFIX = 'stone-paper-scissors-';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alike characters
const PING_MS = 2000;
const DEAD_MS = 9000;

export const cleanCode = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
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

export function hostRoom(h) {
  let code = newCode();
  let peer, live = null, liveCid = null, closed = false, registered = false;

  function start() {
    peer = new Peer(PREFIX + code, peerOptions);
    peer.on('open', () => { registered = true; h.ready(code); });
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id' && !registered) code = newCode();
      else if (e.type === 'browser-incompatible') h.fatal('This browser does not support peer-to-peer play.');
      else if (!registered) h.status("Can't reach the matchmaking server. Retrying…");
    });
    peer.on('connection', (conn) => {
      const cid = conn.metadata?.cid;
      if (live && cid !== liveCid) {
        conn.on('open', () => { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 500); });
        return;
      }
      conn.on('open', () => {
        if (closed) return conn.close();
        live?.drop();
        const isNew = cid !== liveCid;
        liveCid = cid;
        const mine = (live = monitor(conn, h, () => { if (live === mine) { live = null; h.lost(); } }));
        h.open(isNew);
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
    send: (m) => live?.send(m),
    close() {
      closed = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', keep);
      live?.send({ t: 'bye' });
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
      h.open(false);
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

/** Computer opponent that speaks the same protocol as a real guest. */
export function botRoom(h) {
  let closed = false, throwing = null;
  const reply = (m, ms) => setTimeout(() => !closed && h.message(m), ms);
  setTimeout(() => { if (!closed) { h.open(true); reply({ t: 'hello', name: 'Computer' }, 0); } }, 0);
  return {
    async send(m) {
      if (m.t === 'commit') {
        const move = MOVES[crypto.getRandomValues(new Uint32Array(1))[0] % 3];
        const nonce = randomId();
        throwing = { move, nonce };
        reply({ t: 'commit', rid: m.rid, hash: await commitment('guest', m.rid, move, nonce) }, 350);
      } else if (m.t === 'reveal') reply({ t: 'reveal', rid: m.rid, ...throwing }, 0);
      else if (m.t === 'rematch') reply({ t: 'rematch' }, 300);
    },
    close() { closed = true; },
  };
}
