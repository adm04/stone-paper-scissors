import { MOVES, compare, commitment, randomId } from './rules.js';

export const MAX_PLAYERS = 10;
export const TARGETS = [3, 5, 10, 20];
const PICK_MS = 20000; // per round, only when three or more are playing
const REVEAL_MS = 6000;
const INTRO_MS = 4400; // time the clients need for the jump into the match and the opening handclasp, ...
const SHOW_MS = 9600; // ... a throw with its finishing move, ...
const DRAW_MS = 4600; // ... and a draw
const SHOW_MIN_MS = 6500, DRAW_MIN_MS = 3200; // the same without time to enjoy the result, for players in a hurry

const cleanName = (n) => (typeof n === 'string' && n.trim().slice(0, 14)) || 'Player';

/**
 * The rules of a match, run in the room creator's browser. Everyone, the creator included,
 * takes part by joining with a `send` function. Knows nothing about networking or the screen.
 *
 * Phases: lobby -> intro -> pick -> reveal -> show -> pick ... -> over
 */
export class Room {
  constructor(target, times = {}) {
    this.target = target;
    this.times = { showMin: SHOW_MIN_MS, drawMin: DRAW_MIN_MS, pick: PICK_MS, reveal: REVEAL_MS, show: SHOW_MS, draw: DRAW_MS, intro: INTRO_MS, ...times };
    this.players = new Map(); // private client id -> player
    this.phase = 'lobby';
    this.rid = 0; // names each exchange of hashes, never reused
    this.round = 0; // what players see
    this.deadline = 0;
  }

  /** Returns { message, lost } for this connection, or null if the room is full. */
  join(cid, name, send) {
    let p = this.players.get(cid);
    if (!p) {
      if (this.players.size >= MAX_PLAYERS) {
        const gone = [...this.players].find(([, x]) => !x.online);
        if (!gone) return null;
        this.players.delete(gone[0]);
      }
      const taken = new Set([...this.players.values()].map((x) => x.id));
      let id = 0;
      while (taken.has(id)) id++;
      p = { cid, id, score: 0, hash: null, thrown: null };
      this.players.set(cid, p);
    }
    p.name = cleanName(name);
    p.send = send;
    p.online = true;
    // A rejoining player has forgotten the secret behind an earlier pick.
    if (this.phase === 'pick') p.hash = null;
    const current = () => this.players.get(cid) === p && p.send === send;
    send(this.state(p, true));
    if (this.phase === 'pick' && !this.deadline) this.startClock();
    this.sync(p);
    return {
      message: (m) => { if (current()) this.message(p, m); },
      lost: () => {
        if (!current()) return;
        p.online = false;
        this.sync();
        this.advance();
      },
    };
  }

  get online() { return [...this.players.values()].filter((p) => p.online); }

  state(p, hi = false) {
    return {
      t: 'state', hi, you: p.id, phase: this.phase, rid: this.rid, round: this.round, target: this.target, match: this.match,
      left: this.deadline ? Math.max(0, this.deadline - Date.now()) : 0,
      players: this.list(),
    };
  }
  list() {
    return [...this.players.values()].sort((a, b) => a.id - b.id)
      .map(({ id, name, score, online, hash }) => ({ id, name, score, online, locked: !!hash }));
  }
  cast(m) { for (const p of this.online) p.send(m); }
  sync(except) { for (const p of this.online) if (p !== except) p.send(this.state(p)); }

  message(p, m) {
    switch (m.t) {
      case 'commit':
        if (this.phase !== 'pick' || m.rid !== this.rid || p.hash || !/^[0-9a-f]{64}$/.test(m.hash)) return;
        p.hash = m.hash;
        this.sync();
        return this.advance();
      case 'reveal': return this.reveal(p, m);
      case 'next':
        if (this.phase !== 'show' || m.rid !== this.rid) return;
        this.eager.add(p.id);
        return m.idle ? undefined : this.hurry(); // the computer agrees, but is in no hurry itself
      case 'react': return typeof m.e === 'string' && m.e.length < 9 && this.cast({ t: 'react', id: p.id, e: m.e });
      case 'bye':
        this.players.delete(p.cid);
        if (this.players.size < 2 && this.phase !== 'lobby') return this.toLobby();
        this.sync();
        return this.advance();
    }
  }

  toLobby() {
    clearTimeout(this.timer);
    this.phase = 'lobby';
    this.deadline = 0;
    for (const p of this.players.values()) Object.assign(p, { score: 0, hash: null, thrown: null });
    this.sync();
  }

  /** Start a match, or a rematch. */
  start() {
    if (this.phase !== 'lobby' && this.phase !== 'over') return;
    if (this.online.length < 2) return;
    for (const [cid, p] of this.players) if (!p.online) this.players.delete(cid);
    for (const p of this.players.values()) p.score = 0;
    clearTimeout(this.timer);
    this.rid++;
    this.match = randomId(); // names this match on the leaderboard
    this.round = 0;
    this.phase = 'intro';
    this.sync();
    this.timer = setTimeout(() => this.openRound(), this.times.intro);
  }

  openRound() {
    this.rid++;
    this.round++;
    this.phase = 'pick';
    for (const p of this.players.values()) p.hash = p.thrown = null;
    this.startClock();
    this.sync();
  }
  startClock() {
    clearTimeout(this.timer);
    this.deadline = 0;
    if (this.online.length < 3) return;
    this.deadline = Date.now() + this.times.pick;
    this.timer = setTimeout(() => {
      if (this.online.filter((p) => p.hash).length >= 2) return this.lock();
      this.startClock();
      this.sync();
    }, this.times.pick);
  }

  /** Can the match become "first to n" now? Not if someone is there already, or has just won. */
  canAim(n) {
    if (!TARGETS.includes(n)) return false;
    if (this.phase === 'lobby' || this.phase === 'over') return true;
    const best = Math.max(...[...this.players.values()].map((p) => p.score));
    return n > best && !(this.phase === 'show' && best >= this.target);
  }
  /** Change the length of the match, even halfway through. */
  aim(n) {
    if (n === this.target || !this.canAim(n)) return false;
    this.target = n;
    this.sync();
    return true;
  }

  /** Move on if nobody is left to wait for. */
  advance() {
    const on = this.online;
    if (this.phase === 'pick' && on.length >= 2 && on.every((p) => p.hash)) this.lock();
    else if (this.phase === 'reveal' && on.every((p) => !p.hash || p.thrown)) this.settle();
  }

  // Everyone sees all the commitments before anyone gives up their move.
  lock() {
    clearTimeout(this.timer);
    this.phase = 'reveal';
    this.deadline = 0;
    const hashes = {};
    for (const p of this.players.values()) {
      if (!p.online) p.hash = null;
      if (p.hash) hashes[p.id] = p.hash;
    }
    this.cast({ t: 'lock', rid: this.rid, hashes });
    this.timer = setTimeout(() => this.settle(), this.times.reveal);
  }

  async reveal(p, m) {
    const { rid } = this;
    if (this.phase !== 'reveal' || m.rid !== rid || !p.hash || p.thrown || !MOVES.includes(m.move) || typeof m.nonce !== 'string') return;
    const ok = (await commitment(p.id, rid, m.move, m.nonce)) === p.hash;
    if (!ok || this.phase !== 'reveal' || this.rid !== rid) return;
    p.thrown = { move: m.move, nonce: m.nonce };
    this.advance();
  }

  settle() {
    clearTimeout(this.timer);
    const inRound = [...this.players.values()].filter((p) => p.thrown);
    if (inRound.length < 2) return this.openRound();
    this.phase = 'show';
    const throws = {}, gains = {};
    for (const p of inRound) {
      throws[p.id] = p.thrown;
      gains[p.id] = inRound.filter((q) => compare(p.thrown.move, q.thrown.move) > 0).length;
      p.score += gains[p.id];
    }
    this.cast({ t: 'result', rid: this.rid, throws, gains, players: this.list() });
    const won = inRound.some((p) => gains[p.id]);
    this.eager = new Set(); // who has asked to move on
    this.seen = Date.now() + (won ? this.times.showMin : this.times.drawMin);
    this.timer = setTimeout(() => this.goOn(), won ? this.times.show : this.times.draw);
  }

  /** One player asking is enough once everyone has seen how the round ended; before that, all must ask. */
  hurry() {
    clearTimeout(this.timer);
    if (this.online.every((p) => this.eager.has(p.id))) this.goOn();
    else this.timer = setTimeout(() => this.goOn(), Math.max(this.seen - Date.now(), 0));
  }

  goOn() {
    clearTimeout(this.timer);
    // A tie at the top plays on until someone is alone in the lead.
    const [first, second] = [...this.players.values()].map((p) => p.score).sort((a, b) => b - a);
    if (first >= this.target && first !== second) {
      this.phase = 'over';
      this.sync();
    } else this.openRound();
  }

  close() {
    clearTimeout(this.timer);
    for (const p of this.online) if (p.id !== 0) p.send({ t: 'bye' });
    this.players.clear();
  }
}
