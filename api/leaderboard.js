// The monthly leaderboard: a Vercel function in front of a Redis database (see README).
// shortcut: players report their own results, so a determined cheat can invent wins. Fine among friends;
// for prizes, results would have to be decided on a server.
const SHOWN = 20, KEEP = 100 * 86400, PER_HOUR = 200;

// Both run inside Redis in one step, so two results arriving together can't get in each other's way.
const ADD = `
if redis.call('INCR', KEYS[4]) == 1 then redis.call('EXPIRE', KEYS[4], 3600) end
if tonumber(redis.call('GET', KEYS[4])) > ${PER_HOUR} then return 'slow down' end
if not redis.call('SET', KEYS[3], 1, 'NX', 'EX', 259200) then return 'known' end
redis.call('ZINCRBY', KEYS[1], ARGV[2], ARGV[1])
redis.call('HSET', KEYS[2], ARGV[1], ARGV[3])
redis.call('EXPIRE', KEYS[1], ${KEEP})
redis.call('EXPIRE', KEYS[2], ${KEEP})
return 'added'`;
const LIST = `
local out = {}
local function add(id, score, rank) out[#out + 1] = { rank, redis.call('HGET', KEYS[2], id) or 'Player', score, id == ARGV[1] and 1 or 0 } end
local top = redis.call('ZREVRANGE', KEYS[1], 0, ${SHOWN - 1}, 'WITHSCORES')
for i = 1, #top, 2 do add(top[i], top[i + 1], (i + 1) / 2) end
local mine = redis.call('ZREVRANK', KEYS[1], ARGV[1])
if mine and mine >= ${SHOWN} then add(ARGV[1], redis.call('ZSCORE', KEYS[1], ARGV[1]), mine + 1) end
return out`;
const WIN = 1e6; // wins decide the order, points break ties: both fit in one number

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const monthKey = (back) => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back)).toISOString().slice(0, 7); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);

/** Returns null when no database is connected. */
async function run(script, keys, args) {
  const { KV_REST_API_URL: url, KV_REST_API_TOKEN: token } = process.env;
  if (!url || !token) return null;
  const res = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(['EVAL', script, keys.length, ...keys, ...args]) });
  const { result, error } = await res.json();
  if (error) throw new Error(error);
  return result;
}
const guarded = (fn) => async (request) => {
  try { return await fn(request); } catch (e) { console.error(e); return reply({ error: 'unavailable' }, 502); }
};

export const GET = guarded(async (request) => {
  const month = monthKey(new URL(request.url).searchParams.get('month') === 'last' ? 1 : 0), me = request.headers.get('x-player');
  const rows = await run(LIST, [`board:${month}`, `names:${month}`], [isId(me) ? me : '']);
  if (!rows) return reply({ error: 'off' }, 503);
  return reply({ month, rows: rows.map(([rank, name, score, mine]) => ({ rank, name, wins: Math.floor(score / WIN), points: score % WIN, me: mine === 1 })) });
});

export const POST = guarded(async (request) => {
  const b = await request.json().catch(() => null);
  const name = typeof b?.name === 'string' ? b.name.trim().slice(0, 14) : '';
  if (!name || !isId(b.player) || !isId(b.match) || typeof b.won !== 'boolean' || !Number.isInteger(b.points) || b.points < 0 || b.points > 200) return reply({ error: 'bad result' }, 400);
  const month = monthKey(0), ip = request.headers.get('x-real-ip') ?? 'unknown';
  const done = await run(ADD, [`board:${month}`, `names:${month}`, `seen:${b.match}:${b.player}`, `rate:${ip}`], [b.player, (b.won ? WIN : 0) + b.points, name]);
  if (!done) return reply({ error: 'off' }, 503);
  return reply({ done }, done === 'slow down' ? 429 : 200);
});
