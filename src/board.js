// The monthly leaderboard. api/leaderboard.js keeps it.
import { randomId } from './rules.js';

const URL_ = '/api/leaderboard';
/** A secret name for this browser. It is never shown, so nobody can add to somebody else's row. */
function playerId() {
  let id = localStorage.getItem('player');
  if (!id) localStorage.setItem('player', (id = randomId()));
  return id;
}

const send = (result) => fetch(URL_, { method: 'POST', keepalive: true, body: JSON.stringify({ player: playerId(), ...result }) });

// The competition runs from the first to the last day of a month (UTC), and everyone joins again for the next one.
const START = Date.UTC(2026, 11, 27, 11, 30); // the first one opens now; until then people can sign up
export const startsIn = () => Math.max(START - Date.now(), 0);
const month = () => new Date().toISOString().slice(0, 7);
export const joined = () => localStorage.getItem('competing') === month();
export function daysLeft() {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate() - d.getUTCDate() + 1;
}
/** Put this player on the month's list. Returns null when it worked, or what went wrong. */
export async function enter(name) {
  const now = month();
  // An empty result, under a match id that is the same all month.
  const res = await send({ match: now.replace('-', '').padStart(32, '0'), name, won: false, points: 0 }).catch(() => null);
  if (!res?.ok) return res?.status === 503 ? "The competition isn't switched on yet." : "The competition can't be reached right now.";
  localStorage.setItem('competing', now);
  return null;
}
/** Send the result of a finished match: { match, name, won, points }. Sending it twice counts once. */
export function report(result) {
  if (joined() && !startsIn()) send(result).catch(() => {});
}

const dialog = document.getElementById('board'), list = dialog.querySelector('ol'), note = dialog.querySelector('.note'), title = dialog.querySelector('h2');
const el = (tag, cls, text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

let asked = 0;
async function load() {
  const turn = ++asked, which = dialog.querySelector('[name=month]:checked').value;
  const day = new Date();
  title.textContent = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() - (which === 'last' ? 1 : 0))).toLocaleDateString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  note.textContent = 'Loading…';
  list.replaceChildren();
  let data;
  try { data = await (await fetch(`${URL_}?month=${which}`, { headers: { 'x-player': playerId() } })).json(); } catch { data = { error: 'unavailable' }; }
  if (turn !== asked) return;
  if (data.error) note.textContent = data.error === 'off' ? "The leaderboard isn't switched on yet." : "The leaderboard can't be reached right now.";
  else if (!data.rows.length) note.textContent = which === 'last' ? 'Nobody took part last month.' : 'Nobody has joined yet. Be the first, from the Competition card.';
  else note.textContent = which === 'last' ? 'Final result' : startsIn() ? 'On the list. Matches count once the timer runs out.' : 'Most matches won. Starts again next month.';
  list.replaceChildren(...(data.rows ?? []).map((r) => {
    const row = el('li', r.me ? 'mine' : ''), place = el('span', r.rank <= 3 && r.wins ? `medal m${r.rank}` : 'place', r.rank);
    place.setAttribute('aria-label', (r.wins && ['Gold medal, first', 'Silver medal, second', 'Bronze medal, third'][r.rank - 1]) || `Place ${r.rank}`);
    place.setAttribute('role', 'img');
    row.append(place, el('span', 'who', r.me ? `${r.name} (you)` : r.name), el('span', 'won', plural(r.wins, 'win')), el('small', '', plural(r.points, 'point')));
    return row;
  }));
}

export const openBoard = () => { dialog.showModal(); load(); };
document.getElementById('openBoard').onclick = openBoard;
for (const r of dialog.querySelectorAll('[name=month]')) r.onchange = load;
dialog.onclick = (e) => { if (e.target === dialog || e.target.closest('.shut')) dialog.close(); };
