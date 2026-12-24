import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room, MAX_PLAYERS } from '../src/room.js';
import { commitment, compare, randomId } from '../src/rules.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn) => { for (let i = 0; i < 400; i++) { if (fn()) return; await sleep(5); } assert.fail('timed out'); };
const times = { pick: 150, reveal: 80, show: 20, draw: 20, intro: 10 };

function client(room, cid) {
  const c = { log: [], results: [] };
  c.seat = room.join(cid, cid, async (m) => {
    c.log.push(m);
    if (m.t === 'state') Object.assign(c, { id: m.you, st: m });
    if (m.t === 'lock' && c.mine && !c.silent) c.seat.message({ t: 'reveal', ...c.mine, ...c.cheat });
    if (m.t === 'result') c.results.push(m);
  });
  c.pick = async (move) => {
    c.mine = { rid: room.rid, move, nonce: randomId() };
    c.seat.message({ t: 'commit', rid: room.rid, hash: await commitment(c.id, room.rid, move, c.mine.nonce) });
  };
  return c;
}
const begin = (room) => { room.start(); return until(() => room.phase === 'pick'); };
const table = (n, target = 99) => {
  const room = new Room(target, times);
  return [room, Array.from({ length: n }, (_, i) => client(room, `c${i}`))];
};

test('compare', () => {
  assert.equal(compare('rock', 'scissors'), 1);
  assert.equal(compare('scissors', 'paper'), 1);
  assert.equal(compare('paper', 'rock'), 1);
  assert.equal(compare('rock', 'paper'), -1);
  assert.equal(compare('rock', 'rock'), 0);
});

test('ten players score one point per player beaten; an eleventh is refused', async () => {
  const [room, cs] = table(MAX_PLAYERS);
  assert.equal(room.join('extra', 'x', () => {}), null);
  await begin(room);
  const moves = ['rock', 'rock', 'rock', 'paper', 'paper', 'scissors', 'scissors', 'scissors', 'scissors', 'scissors'];
  await Promise.all(cs.map((c, i) => c.pick(moves[i])));
  await until(() => cs[9].results.length);
  assert.deepEqual(Object.values(cs[9].results[0].gains), [5, 5, 5, 3, 3, 2, 2, 2, 2, 2]);
  room.close();
});

test('no move leaves the host before every commitment is in', async () => {
  const [room, cs] = table(3);
  await begin(room);
  await cs[0].pick('rock');
  await cs[1].pick('paper');
  assert.ok(!cs[2].log.some((m) => m.t === 'lock' || m.t === 'result' || JSON.stringify(m).includes('nonce')));
  room.close();
});

test('the clock leaves slow players out, and waits if fewer than two have picked', async () => {
  const [room, cs] = table(3);
  await begin(room);
  await cs[0].pick('rock');
  await sleep(200);
  assert.equal(room.phase, 'pick');
  await cs[1].pick('scissors');
  await until(() => cs[0].results.length);
  assert.deepEqual(cs[0].results[0].gains, { 0: 1, 1: 0 });
  room.close();
});

test('switching move after locking in, or never revealing, sits the round out', async () => {
  const [room, cs] = table(4);
  cs[3].cheat = { move: 'paper' };
  cs[2].silent = true;
  await begin(room);
  await Promise.all([cs[0].pick('rock'), cs[1].pick('scissors'), cs[2].pick('rock'), cs[3].pick('scissors')]);
  await until(() => cs[0].results.length);
  assert.deepEqual(Object.keys(cs[0].results[0].gains), ['0', '1']);
  room.close();
});

test('a tie at the top plays on, then a sole leader wins, then rematch', async () => {
  const [room, cs] = table(3, 1);
  await begin(room);
  await Promise.all([cs[0].pick('rock'), cs[1].pick('rock'), cs[2].pick('scissors')]);
  await until(() => room.rid === 3);
  assert.equal(room.phase, 'pick');
  await Promise.all([cs[0].pick('rock'), cs[1].pick('scissors'), cs[2].pick('scissors')]);
  await until(() => room.phase === 'over');
  assert.deepEqual(cs[1].st.players.map((p) => p.score), [3, 1, 0]);
  await begin(room);
  assert.deepEqual(cs[1].st.players.map((p) => p.score), [0, 0, 0]);
  room.close();
});

test('dropping out does not block a round; rejoining keeps the score', async () => {
  const [room, cs] = table(3);
  await begin(room);
  await Promise.all([cs[0].pick('scissors'), cs[1].pick('scissors'), cs[2].pick('rock')]);
  await until(() => room.rid === 3);
  await cs[0].pick('rock');
  await cs[1].pick('scissors');
  cs[2].seat.lost();
  await until(() => room.rid === 4);
  const back = client(room, 'c2');
  assert.equal(back.id, 2);
  assert.equal(back.st.players[2].score, 2);
  assert.equal(back.st.phase, 'pick');
  cs[2].seat.lost(); // the old connection timing out must not kick the new one
  assert.ok(room.players.get('c2').online);
  room.close();
});

test('leaving frees the seat; the last player goes back to the lobby', () => {
  const [room, cs] = table(2);
  room.start();
  cs[1].seat.message({ t: 'bye' });
  assert.equal(room.phase, 'lobby');
  assert.equal(client(room, 'new').id, 1);
  room.close();
});
