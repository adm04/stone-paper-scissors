import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { GET, POST } from '../api/leaderboard.js';

const realFetch = globalThis.fetch;
const id = (c) => c.repeat(32), good = { player: id('a'), match: id('b'), name: ' Asha ', won: true, points: 5 };
const post = (body) => POST(new Request('http://x/api/leaderboard', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }));
/** Pretend to be the database: answers `result` and records what was asked. */
function database(result) {
  Object.assign(process.env, { KV_REST_API_URL: 'http://db', KV_REST_API_TOKEN: 't' });
  const asked = [];
  globalThis.fetch = async (_, o) => { asked.push(JSON.parse(o.body)); return Response.json({ result }); };
  return asked;
}
afterEach(() => { globalThis.fetch = realFetch; delete process.env.KV_REST_API_URL; delete process.env.KV_REST_API_TOKEN; });

test('without a database the leaderboard says it is off', async () => {
  assert.equal((await post(good)).status, 503);
  assert.equal((await GET(new Request('http://x/api/leaderboard'))).status, 503);
});

test('a result is stored under the current month; nonsense never reaches the database', async () => {
  const asked = database('added');
  for (const bad of ['{', 'null', { ...good, name: '  ' }, { ...good, player: 'me' }, { ...good, match: undefined }, { ...good, won: 1 }, { ...good, points: -1 }, { ...good, points: 1e9 }, { ...good, points: 1.5 }]) assert.equal((await post(bad)).status, 400);
  assert.equal(asked.length, 0);
  assert.equal((await post(good)).status, 200);
  const month = new Date().toISOString().slice(0, 7);
  assert.equal(asked[0][3], `board:${month}`);
  assert.deepEqual(asked[0].slice(-3), [good.player, 1000005, 'Asha']);
});

test('the list has wins and points, and never anyone\'s secret id', async () => {
  database([[1, 'Asha', '3000012', 1], [2, 'Ravi', '4', 0]]);
  const { rows } = await (await GET(new Request('http://x/api/leaderboard', { headers: { 'x-player': good.player } }))).json();
  assert.deepEqual(rows, [{ rank: 1, name: 'Asha', wins: 3, points: 12, me: true }, { rank: 2, name: 'Ravi', wins: 0, points: 4, me: false }]);
});
