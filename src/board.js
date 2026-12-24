// The monthly leaderboard. api/leaderboard.js keeps it.
import { randomId } from './rules.js';

const URL_ = '/api/leaderboard';
/** A secret name for this browser. It is never shown, so nobody can add to somebody else's row. */
function playerId() {
  let id = localStorage.getItem('player');
  if (!id) localStorage.setItem('player', (id = randomId()));
  return id;
}

/** Send this player's result of a finished match: { match, name, won, points }. Sending it twice counts once. */
export function report(result) {
  fetch(URL_, { method: 'POST', keepalive: true, body: JSON.stringify({ player: playerId(), ...result }) }).catch(() => {});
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
  else if (!data.rows.length) note.textContent = which === 'last' ? 'Nobody played last month.' : 'Nobody has played yet this month. Win a match with friends to take first place.';
  else note.textContent = which === 'last' ? 'Final result' : 'Most matches won. Starts again next month.';
  list.replaceChildren(...(data.rows ?? []).map((r) => {
    const row = el('li', r.me ? 'mine' : ''), place = el('span', r.rank <= 3 ? `medal m${r.rank}` : 'place', r.rank);
    place.setAttribute('aria-label', ['Gold medal, first', 'Silver medal, second', 'Bronze medal, third'][r.rank - 1] ?? `Place ${r.rank}`);
    place.setAttribute('role', 'img');
    row.append(place, el('span', 'who', r.me ? `${r.name} (you)` : r.name), el('span', 'won', plural(r.wins, 'win')), el('small', '', plural(r.points, 'point')));
    return row;
  }));
}

document.getElementById('openBoard').onclick = () => { dialog.showModal(); load(); };
for (const r of dialog.querySelectorAll('[name=month]')) r.onchange = load;
dialog.onclick = (e) => { if (e.target === dialog || e.target.closest('.shut')) dialog.close(); };
