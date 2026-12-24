import '@fontsource-variable/figtree';
import '@fontsource/instrument-serif/400-italic.css';
import './style.css';
import { MOVES, LABEL, VERB, BEATS, commitment, randomId, codeFrom } from './rules.js';
import { Room, MAX_PLAYERS } from './room.js';
import { hostRoom, joinRoom, localSeat, addBot } from './net.js';
import { cutPage, breakGlass, celebrate, mourn, clearFx } from './fx.js';
import { surge, wave, leap } from './surge.js';
import { pourMetal } from './metal.js';
import { pourLight } from './flow.js';
import { createLoader } from './loader.js';
import { createHome } from './home.js';
import { report, enter, joined, daysLeft, startsIn, openBoard } from './board.js';
import { sfx, isMuted, toggleMute } from './sound.js';

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const moveButtons = [...document.querySelectorAll('[data-move]')];

let stage = null; // stays null if WebGL is unavailable; the game still works without it
let accents = [];
let epoch = 0; // bumped whenever an in-flight animation must be abandoned
let g = null;

/** This player's view of a game. `room` is set only for the player who created it. */
const freshGame = () => ({
  link: null, room: null, close: [], code: '',
  me: 0, phase: 'lobby', rid: 0, target: 0, players: [], endsAt: 0,
  mine: null, hashes: null, connected: true, showing: false,
  revealed: false, // the throws are on screen, so a move can be chosen for the next round
  ended: false, // ... and the animation is over, so a tap anywhere moves on
  queued: null, // the move for the next round
});

// ---------- UI ----------
const screen = (s, how = wave) => {
  if (document.body.dataset.screen === s) return;
  how(() => {
    document.body.dataset.screen = s;
    if (s === 'home') { showMonth(); home.enter(); }
    stage?.setMode(s === 'game' ? 'game' : 'hero', s === 'home');
  });
};
/** Where the menu leaves room for the big hand. */
function heroSpot() {
  if (document.body.dataset.screen === 'home') return home.spot();
  const w = innerWidth, h = innerHeight;
  if (w >= 900) return { x: w * 0.7, y: h * 0.5, size: Math.min(h * 0.62, w * 0.5) };
  const card = $('lobby');
  const top = 54, room = Math.max((card?.offsetTop ?? h * 0.45) - top, 90);
  return { x: w / 2, y: top + room / 2, size: Math.min(room * 0.92, w * 0.95) };
}
let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3200);
}
function shout(text, cls = '', result = false) {
  const el = $('shout');
  el.classList.toggle('result', result);
  el.querySelectorAll('.word').forEach((n) => n.remove());
  if (!text) return;
  const w = document.createElement('div');
  w.className = `word ${cls}`;
  w.textContent = text;
  el.append(w);
}
let layout = { ring: false, labels: {} };
function emoji(char, id) {
  const e = document.createElement('div');
  e.className = `emoji from-${id === g.me ? 'me' : 'op'}`;
  e.classList.toggle('say', /^\w/.test(char)); // words rather than a picture
  e.style.setProperty('--c', accents[id] ?? '#fff');
  e.textContent = char;
  const at = layout.ring && layout.labels[id];
  if (at) Object.assign(e.style, { left: `${Math.min(Math.max(at.x, 62), innerWidth - 62)}px`, top: `${at.y - 30}px` });
  $('shout').append(e);
  setTimeout(() => e.remove(), 1600);
}

const player = (id) => g.players.find((p) => p.id === id);
const others = () => g.players.filter((p) => p.id !== g.me);
const isGroup = () => g.players.length > 2;
const text = (tag, content, cls = '') => Object.assign(document.createElement(tag), { textContent: content, className: cls });

function onLayout(l) {
  layout = l;
  document.body.toggleAttribute('data-ring', l.ring);
  document.body.style.setProperty('--ring-y', `${l.cy}px`);
  if (g) showPlayers();
}

function setScore(el, value) {
  el.style.setProperty('--p', Math.min(value / g.target, 1) || 0);
  if (el.textContent !== String(value) && value) {
    surge(el, 'scan', accents[el === $('meScore') ? g.me : others()[0]?.id]);
  }
  el.textContent = value;
}
/** The length of the match, which the room's creator can change at any time. */
function showTarget() {
  const label = $('targetLabel');
  label.querySelector('b').textContent = `First to ${g.target}`;
  label.querySelector('small').textContent = g.code && `Room ${g.code}`;
  label.disabled = !g.room;
  for (const b of document.querySelectorAll('[data-aim]')) {
    const n = Number(b.dataset.aim);
    b.setAttribute('aria-pressed', n === g.target);
    b.disabled = n !== g.target && !g.room?.canAim(n);
  }
}
function openRounds(yes) {
  $('rounds').hidden = !yes;
  $('targetLabel').setAttribute('aria-expanded', yes);
}
/** Names and scores: two plates for a duel, a tag per hand for a group. */
function showPlayers(gains) {
  const me = player(g.me), op = others()[0];
  if (!me) return;
  $('meName').textContent = me.name;
  setScore($('meScore'), me.score);
  $('opName').textContent = op?.name ?? '';
  setScore($('opScore'), op?.score ?? 0);
  showTarget();
  $('tags').replaceChildren(...(isGroup() ? g.players : []).map((p, i) => {
    const el = text('div', '', 'tag');
    el.classList.toggle('mine', p.id === g.me);
    el.classList.toggle('off', !p.online);
    el.classList.toggle('locked', p.locked && g.phase === 'pick');
    el.style.setProperty('--c', accents[p.id] ?? '#fff');
    el.append(text('span', p.id === g.me ? 'You' : p.name), text('b', p.score));
    if (gains?.[p.id]) el.append(text('em', `+${gains[p.id]}`));
    // Without the 3D stage there are no positions, so fall back to a list.
    const at = layout.labels[p.id] ?? { x: innerWidth / 2, y: 90 + i * 32 };
    const half = innerWidth <= 560 ? 42 : 64, x = Math.min(Math.max(at.x, half), innerWidth - half);
    el.style.left = `${x}px`;
    // At the sides of a narrow screen there is no room behind the hand, so sit just below it.
    el.style.top = `${at.y + (Math.abs(x - at.x) > 4 ? 34 : 0)}px`;
    return el;
  }));
}

function showLobby() {
  if (document.body.dataset.screen !== 'lobby') screen('lobby');
  const host = !!g.room, n = g.players.length;
  $('rosterBlock').hidden = false;
  $('shareBlock').hidden = !g.code;
  if ($('roomCode').textContent !== g.code && g.code) requestAnimationFrame(() => surge($('roomCode'), 'scan', '#8fb4ff', { ms: 1500 }));
  $('roomCode').textContent = g.code;
  $('lobbyStatus').textContent = g.code ? 'Send your friends the link or this code.' : 'Setting up your room…';
  $('count').textContent = `${n} of ${MAX_PLAYERS} players${host ? '' : ` · first to ${g.target}`}`;
  $('lobbyRounds').hidden = !host;
  showTarget();
  const before = new Map([...$('roster').children].map((li) => [li.dataset.id, li]));
  $('roster').replaceChildren(...g.players.map((p) => {
    const li = before.get(String(p.id)) ?? text('li', ''); // the same row, so a light on it carries on
    li.className = p.online ? '' : 'off';
    const dot = document.createElement('i');
    dot.style.setProperty('--c', accents[p.id] ?? '#fff');
    li.dataset.id = p.id;
    li.replaceChildren(dot, text('span', p.id === g.me ? `${p.name} (you)` : p.name));
    return li;
  }));
  $('start').hidden = !host;
  $('start').disabled = g.players.filter((p) => p.online).length < 2;
  $('lobbyHint').textContent = host
    ? (n < 2 ? 'Keep this page open while your friends join.' : n > 2 ? 'You score a point for every player you beat.' : '')
    : `Waiting for ${player(0)?.name ?? 'the host'} to start…`;
  stage?.layout(); // the list may have grown
  for (const li of $('roster').children) if (!before.has(li.dataset.id)) surge(li, 'scan', accents[li.dataset.id], { delay: before.size ? 0 : 500 });
}

const prompt = (t) => { if ($('prompt').textContent !== t) $('prompt').textContent = t; };
function refresh() {
  const over = g.phase === 'over', host = !!g.room;
  document.body.dataset.phase = g.phase;
  $('moves').hidden = over;
  $('rematch').hidden = !over || !host;
  for (const b of moveButtons) {
    b.disabled = !g.connected || !(g.revealed || (g.phase === 'pick' && !g.mine));
    b.classList.toggle('picked', (g.queued ?? g.mine?.move) === b.dataset.move);
  }
  if (g.showing) return; // the round's animation owns the prompt
  const here = g.players.filter((p) => p.online), op = others()[0];
  const secs = g.endsAt ? ` · ${Math.max(0, Math.ceil((g.endsAt - Date.now()) / 1000))}s` : '';
  if (!g.connected) prompt('Connection lost. Getting you back in…');
  else if (over) prompt(host ? 'Good game' : `Good game. Waiting for ${player(0)?.name ?? 'the host'} to play again`);
  else if (g.phase === 'intro') prompt(isGroup() ? 'Shake on it!' : `${player(g.me).name} vs ${op.name}`);
  else if (g.phase !== 'pick') prompt(g.mine ? 'Everyone is in…' : 'Round in progress. You join the next one');
  else if (here.length < 2) prompt(`${isGroup() ? 'Everyone' : op?.name} lost connection. Waiting for them to come back…`);
  else if (g.mine) prompt(isGroup() ? `Locked in. ${here.filter((p) => p.locked).length} of ${here.length} ready${secs}` : `Locked in. Waiting for ${op.name}…`);
  else prompt(!isGroup() && op.locked ? `${op.name} is ready. Your move` : `Pick your move${secs}`);
}
setInterval(() => { if (g?.phase === 'pick' && g.endsAt) refresh(); }, 250);

const myName = () => $('name').value.trim() || 'Player';

// ---------- Game ----------
/** Abandon whatever is on screen and get ready for what comes next. */
function resetScene() {
  clearFx();
  shout('');
  stage?.idle();
  document.body.classList.remove('warping');
}
function seatHands() { stage?.setPlayers(g.players.map((p) => p.id), g.me); }

function onState(m) {
  if (!Array.isArray(m.players) || m.players.length > MAX_PLAYERS) return;
  const newRound = m.hi || m.rid !== g.rid || (m.phase !== g.phase && m.phase !== 'show');
  const gone = g.players.filter((p) => p.id !== m.you && !m.players.some((q) => q.id === p.id)).map((p) => p.name);
  if (gone.length) toast(`${gone.join(', ')} left the game.`);
  if (g.target && m.target !== g.target) toast(`Now it's first to ${m.target}.`);
  Object.assign(g, { me: m.you, phase: m.phase, rid: m.rid, round: m.round, target: m.target, players: m.players, connected: true });
  g.endsAt = m.left ? Date.now() + m.left : 0;
  if (g.phase === 'lobby') {
    epoch++;
    g.showing = g.revealed = g.ended = false;
    g.queued = null;
    resetScene();
    return showLobby();
  }
  if (newRound) {
    epoch++;
    g.showing = g.revealed = g.ended = false;
    if (g.phase === 'pick' || m.hi) g.mine = g.hashes = null;
  }
  if (g.showing) return showTarget(); // someone dropped mid-animation; the next round picks it up
  const jump = newRound && g.phase === 'intro' && stage && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (document.body.dataset.screen !== 'game') screen('game', jump ? leap : wave);
  seatHands();
  showPlayers();
  if (newRound) {
    resetScene();
    if (g.phase === 'intro') intro(jump);
    if (g.phase === 'over') {
      const best = [...g.players].sort((a, b) => b.score - a.score)[0];
      const won = best.id === g.me, me = player(g.me);
      // Matches against the computer have no room code and don't count.
      if (g.code && me && m.match) report({ match: m.match, name: me.name, won, points: me.score });
      shout(won ? 'You win the match!' : `${best.name} wins the match`, won ? 'win' : '', true);
      won ? celebrate(180) : mourn();
      requestAnimationFrame(() => surge($('rematch'), 'scan'));
    }
  }
  refresh();
  if (!newRound || g.phase === 'intro') return;
  const { queued } = g;
  g.queued = null;
  if (queued && g.phase === 'pick') pick(queued);
}

/** Ask to skip the rest of this round. */
function next() {
  g.link.send({ t: 'next', rid: g.rid });
  if (g.ended) prompt('Next round…');
}
addEventListener('click', (e) => {
  if (!g?.ended || g.phase !== 'show' || e.target.closest('button, dialog, .target')) return;
  next();
});

async function intro(jump) {
  const at = epoch, game = g;
  if (jump) {
    document.body.classList.add('warping');
    sfx.warp();
    await stage.warp();
    if (game !== g || at !== epoch) return;
    document.body.classList.remove('warping');
  }
  stage?.scan();
  const words = isGroup() ? ['Get ready', 'Fight!'] : ['VS', 'Fight!'];
  const ids = [player(g.me), ...others()].filter((p) => p.online).map((p) => p.id);
  stage?.dab(ids, (i) => { shout(words[i], i ? 'win' : ''); sfx.dab(i); }, () => game === g && at === epoch);
}

async function pick(move) {
  if (g?.revealed && g.connected) {
    g.queued = move;
    sfx.pick();
    refresh();
    return next();
  }
  if (g?.phase !== 'pick' || g.mine || !g.connected) return;
  const game = g, at = epoch, mine = { move, nonce: randomId() };
  g.mine = mine;
  sfx.pick();
  stage?.preview(move);
  refresh();
  surge(moveButtons.find((b) => b.dataset.move === move), 'power', accents[g.me]);
  mine.hash = await commitment(g.me, g.rid, move, mine.nonce);
  if (game === g && at === epoch) g.link.send({ t: 'commit', rid: g.rid, hash: mine.hash });
}

// Every commitment is in, so it is now safe to send the real move.
function onLock(m) {
  if (m.rid !== g.rid) return;
  g.hashes = m.hashes;
  g.phase = 'reveal';
  g.endsAt = 0;
  if (g.mine?.hash && m.hashes[g.me] === g.mine.hash) g.link.send({ t: 'reveal', rid: g.rid, move: g.mine.move, nonce: g.mine.nonce });
  else g.mine = null; // too late for this round
  refresh();
}

async function onResult(m) {
  if (m.rid !== g.rid || g.phase !== 'reveal') return;
  const at = ++epoch, game = g;
  const alive = () => game === g && at === epoch;
  g.phase = 'show';
  g.showing = true;
  refresh();
  prompt(`Round ${g.round}`);
  const ids = Object.keys(m.throws).map(Number);
  // Don't take the host's word for it: check each move against what that player locked in.
  if (g.hashes) {
    const ok = await Promise.all(ids.map(async (id) => MOVES.includes(m.throws[id].move)
      && (await commitment(id, m.rid, m.throws[id].move, m.throws[id].nonce)) === g.hashes[id]));
    if (!alive()) return;
    if (ok.includes(false)) {
      toast("A move didn't match what was locked in, so the game was stopped.");
      return leave();
    }
  }
  const moves = Object.fromEntries(ids.map((id) => [id, m.throws[id].move]));
  const words = ['Stone', 'Paper', 'Scissors', 'Shoot!'];
  const beat = (i) => { shout(words[i]); i < 3 ? sfx.pump(i) : sfx.shoot(); };
  if (stage) await stage.throwHands(moves, beat, alive);
  else for (let i = 0; i < 4 && alive(); i++) { beat(i); await wait(450); }
  if (!alive()) return;
  g.revealed = true;
  refresh();

  const gain = m.gains[g.me], nobody = ids.every((id) => !m.gains[id]);
  const duel = !isGroup();
  shout('');
  const topMove = moves[ids.reduce((a, b) => (m.gains[b] > m.gains[a] ? b : a), ids[0])];
  prompt(nobody ? 'Same again…' : `${LABEL[topMove]} ${VERB[topMove]} ${LABEL[BEATS[topMove]].toLowerCase()}`);
  await stage?.finish(moves, m.gains, {
    transform: sfx.transform,
    cut: () => cutPage($('stage'), accents[ids.find((id) => moves[id] === BEATS.scissors)] ?? '#8dfcc8', sfx),
    cover: (on) => document.body.classList.toggle('covered', on),
    sound: (name) => sfx[name](),
    crack: () => { sfx.smash(); breakGlass($('stage'), innerWidth / 2, layout.cy, sfx); },
  }, alive);
  if (!alive()) return;

  if (gain === undefined) prompt('You missed this round');
  else if (nobody) { shout('Draw!', '', true); prompt(duel ? `Both threw ${LABEL[moves[g.me]].toLowerCase()}` : 'Nobody scored'); }
  else if (duel) {
    const w = ids.find((id) => m.gains[id]), l = ids.find((id) => id !== w);
    shout(gain ? 'You win!' : 'You lose', gain ? 'win' : 'lose', true);
    prompt(`${LABEL[moves[w]]} ${VERB[moves[w]]} ${LABEL[moves[l]].toLowerCase()}`);
  } else {
    shout(`+${gain}`, gain ? 'win' : '', true);
    prompt(gain ? `You beat ${gain} ${gain === 1 ? 'player' : 'players'}` : 'You beat nobody this time');
  }
  g.players = m.players;
  showPlayers(m.gains);
  if (nobody) sfx.draw();
  else if (gain) { sfx.win(); celebrate(); }
  else if (gain === 0) { sfx.lose(); mourn(); }
  g.ended = true;
  prompt(g.queued ? 'Next round…' : `${$('prompt').textContent} · tap to continue`);
}

const handlers = {
  status(t) {
    if (!g.players.length) $('lobbyStatus').textContent = t;
    else if (g.connected) return;
    else if (document.body.dataset.screen === 'lobby') $('lobbyHint').textContent = t;
    else prompt(t);
  },
  fatal(t) { toast(t); leave(); },
  open() { g.link.send({ t: 'hello', name: myName() }); },
  lost() {
    g.connected = false;
    g.showing = g.revealed = g.ended = false;
    epoch++; // the host tells us where the game is once we are back
    if (document.body.dataset.screen === 'lobby') $('lobbyHint').textContent = 'Connection lost. Getting you back in…';
    else { resetScene(); refresh(); }
  },
  message(m) {
    switch (m.t) {
      case 'state': return onState(m);
      case 'lock': return onLock(m);
      case 'result': return onResult(m);
      case 'react':
        if (REACTIONS.includes(m.e) && player(m.id) && document.body.dataset.screen === 'game') emoji(m.e, m.id);
        return;
      case 'full': toast(`That room is full. It holds ${MAX_PLAYERS} players.`); return leave();
      case 'moved': toast('You opened this game in another tab.'); return leave();
      case 'bye': toast('The host closed the room.'); return leave();
    }
  },
};

/** Begin a new game; returns handlers that go quiet once that game has ended. */
function start() {
  if (!crypto.subtle) { toast('Open this page over HTTPS to play.'); return null; }
  localStorage.setItem('name', $('name').value.trim());
  shutdown();
  const game = (g = freshGame());
  $('rosterBlock').hidden = $('shareBlock').hidden = true;
  $('roomCode').textContent = '';
  $('roster').replaceChildren();
  return Object.fromEntries(Object.entries(handlers).map(([k, fn]) => [k, (...a) => { if (g === game) fn(...a); }]));
}
function shutdown() {
  epoch++;
  if (!g) return;
  g.room?.close();
  g.link?.close();
  g.close.forEach((x) => x.close());
  g = null;
}
function leave() {
  shutdown();
  openRounds(false);
  resetScene();
  stage?.setPlayers([0, 1], 0);
  setInvite('');
  tidyAddress();
  screen('home');
}

// ---------- Wiring ----------
showMonth();
pourMetal(document.querySelectorAll('.btn.primary'));
pourLight(document.querySelectorAll('#home .mode'));
const home = createHome({
  aim: () => { if (document.body.dataset.screen === 'home') stage?.aim(); },
  hand: (what, ...args) => { stage?.[what](...args); if (what === 'poke' && args[0]) sfx.pick(); },
});
/** Opened from an invite link: go straight to the join card, with the code filled in. */
function setInvite(code) {
  $('code').value = code;
  $('joinBig').textContent = code || 'Code';
  $('joinSub').textContent = code ? "you've been challenged" : "from a friend's invite";
  if (code) home.show('join');
}
const chosenTarget = () => Number(document.querySelector('[name=target]:checked').value);

/** Friends and the leaderboard need to know who is who. */
function named() {
  if ($('name').value.trim()) return true;
  toast('Enter your name first.');
  $('name').focus();
  return false;
}
function join(code) {
  if (code.length !== 5) return toast('Room codes have 5 characters.');
  if (!named()) return;
  const h = start();
  if (!h) return;
  $('lobbyStatus').textContent = `Connecting to room ${code}…`;
  screen('lobby');
  g.code = code;
  history.replaceState(history.state, '', `?room=${code}`); // so a reload finds the way back
  g.link = joinRoom(code, h);
}
function create() {
  if (!named()) return;
  const h = start();
  if (!h) return;
  const game = g;
  $('lobbyStatus').textContent = 'Setting up your room…';
  screen('lobby');
  g.room = new Room(chosenTarget());
  g.link = localSeat(g.room, 'host', myName(), h);
  g.close.push(hostRoom(g.room, {
    status: (t) => { if (g === game && !g.code) $('lobbyStatus').textContent = t; },
    fatal: h.fatal,
    ready(code) {
      if (g !== game || g.code) return;
      g.code = code;
      if (g.phase === 'lobby' && g.players.length) showLobby();
    },
  }));
}
function showMonth() {
  $('compete').lastChild.textContent = joined() ? 'See the leaderboard' : 'Join the competition';
  const left = startsIn(), days = daysLeft();
  document.body.toggleAttribute('data-soon', left > 0);
  if (left) {
    const s = Math.ceil(left / 1000), parts = [[Math.floor(s / 86400), 'day'], [Math.floor(s / 3600) % 24, 'hr'], [Math.floor(s / 60) % 60, 'min'], [s % 60, 'sec']];
    document.querySelectorAll('.timer b').forEach((el, i) => { el.dataset.unit = i ? parts[i][1] : 'days'; el.textContent = String(parts[i][0]).padStart(2, '0'); });
    const [n, unit] = parts.find(([n]) => n) ?? parts[3];
    $('monthBig').textContent = `${n} ${unit}${n === 1 || unit !== 'day' ? '' : 's'}`;
    $('monthSub').textContent = joined() ? "you're in · starts soon" : 'until it starts';
    return;
  }
  $('monthBig').textContent = new Date().toLocaleDateString('en', { month: 'short', timeZone: 'UTC' });
  $('monthSub').textContent = `${joined() ? "you're in · " : ''}${days === 1 ? 'last day' : `${days} days left`}`;
}
setInterval(() => { if (document.body.dataset.screen === 'home' && document.body.hasAttribute('data-soon')) showMonth(); }, 1000);
async function compete() {
  if (joined()) return openBoard();
  if (!named()) return;
  localStorage.setItem('name', $('name').value.trim());
  $('compete').disabled = true;
  const problem = await enter($('name').value.trim());
  $('compete').disabled = false;
  if (problem) return toast(problem);
  showMonth();
  openBoard();
}
function practise() {
  const h = start();
  if (!h) return;
  const { room } = Object.assign(g, { room: new Room(chosenTarget()) });
  g.link = localSeat(room, 'host', myName(), { message: (m) => { if (m.phase !== 'lobby') h.message(m); } });
  g.close.push(addBot(room));
  setTimeout(() => room.start(), 20);
}
$('panel').onsubmit = (e) => {
  e.preventDefault();
  const card = document.querySelector('.mode[aria-current=true]').dataset.card;
  if (card === 'create') create();
  if (card === 'join') join(codeFrom($('code').value));
  if (card === 'practise') practise();
  if (card === 'compete') compete();
};
const invited = codeFrom(new URLSearchParams(location.search).get('room') || '');
$('leaveLobby').onclick = $('leave').onclick = leave;
$('start').onclick = $('rematch').onclick = () => {
  if (g.players.filter((p) => p.online).length < 2) return toast('Nobody else is connected right now.');
  g.room.start();
};

$('targetLabel').onclick = () => { showTarget(); openRounds($('rounds').hidden); };
for (const b of document.querySelectorAll('[data-aim]')) b.onclick = () => {
  openRounds(false);
  if (Number(b.dataset.aim) !== g.target && !g.room?.aim(Number(b.dataset.aim))) toast('This match has just been decided.');
};
addEventListener('pointerdown', (e) => { if (!e.target.closest('.target')) openRounds(false); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') openRounds(false); });

const canShare = !!navigator.share && matchMedia('(pointer: coarse)').matches;
if (canShare) $('share').textContent = 'Send invite link';
$('share').onclick = async () => {
  const url = `${location.origin}${location.pathname}?room=${g.code}`;
  try {
    if (canShare) await navigator.share({ title: 'Stone Paper Scissors', text: 'Stone paper scissors. Come and play.', url });
    else { await navigator.clipboard.writeText(url); toast('Link copied. Send it to your friends.'); }
  } catch (e) {
    if (e.name !== 'AbortError') toast(url);
  }
};

for (const b of moveButtons) b.onclick = () => pick(b.dataset.move);
addEventListener('keydown', (e) => {
  if (document.body.dataset.screen !== 'game' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (MOVES[e.key - 1]) pick(MOVES[e.key - 1]);
  else if ((e.key === 'Enter' || e.key === ' ') && g?.ended && g.phase === 'show' && !e.target.closest('button')) next();
});

const reactButtons = [...$('reacts').children, ...$('says').children];
const REACTIONS = reactButtons.map((b) => b.textContent);
let lastReact = 0;
for (const b of reactButtons) b.onclick = () => {
  if (!g?.connected || Date.now() - lastReact < 400) return;
  lastReact = Date.now();
  g.link.send({ t: 'react', e: b.textContent });
};
const muteLabel = () => { $('mute').textContent = isMuted() ? 'Sound off' : 'Sound on'; };
$('mute').onclick = () => { toggleMute(); muteLabel(); };
muteLabel();

$('name').value = localStorage.getItem('name') || '';
$('code').oninput = (e) => {
  const { value } = e.target;
  if (value.length > 5 || /[^a-z0-9]/i.test(value)) e.target.value = codeFrom(value);
};
setInvite(invited);

// ---------- The Back button ----------
// Whatever is open on top of the home screen gets one entry in the browser's history, so Back closes it
// instead of leaving the site.
const board = $('board'), menu = $('home');
const isDeep = () => document.body.dataset.screen !== 'home' || board.open || menu.hasAttribute('data-open');
function tidyAddress() { if (!$('code').value) history.replaceState(history.state, '', location.pathname); }
function keepHistory() {
  if (isDeep() === !!history.state?.deep) return;
  if (isDeep()) history.pushState({ deep: true }, '');
  else history.back();
}
let warned = 0;
addEventListener('popstate', () => {
  tidyAddress();
  if (history.state?.deep) return keepHistory(); // Forward, with nothing to go forward to
  if (!isDeep()) return;
  if (board.open) board.close();
  else if (document.body.dataset.screen === 'game' && Date.now() - warned > 3000) {
    // An edge swipe is easily made by accident, and the host leaving ends it for everyone.
    warned = Date.now();
    toast('Go back again to leave the match.');
    keepHistory();
  } else if (document.body.dataset.screen !== 'home') leave();
  else home.close();
});
if (history.state?.deep) history.replaceState(null, ''); // reloaded with something open
const watch = new MutationObserver(keepHistory);
watch.observe(document.body, { attributeFilter: ['data-screen'] });
watch.observe(board, { attributeFilter: ['open'] });
watch.observe(menu, { attributeFilter: ['data-open'] });

// Closing the host's page ends the room, so say so rather than leave everyone waiting.
addEventListener('pagehide', () => g?.room?.close());
addEventListener('pageshow', (e) => { if (e.persisted && g?.room) leave(); });

// ---------- Background ----------
const SCENE_NAMES = { garden: 'Moon garden', meadow: 'Flower garden', volcano: 'Volcano', ocean: 'Underwater', beach: 'Beach', cave: 'Cave', crowd: 'Crowd' };
let sceneName = SCENE_NAMES[localStorage.getItem('scene')] ? localStorage.getItem('scene') : 'garden';
function labelScene() {
  document.body.dataset.scene = sceneName;
  $('scene').textContent = 'Scene';
  $('sceneBig').textContent = SCENE_NAMES[sceneName];
  // Long words get smaller letters, so they fit the card.
  $('sceneBig').style.setProperty('--fit', Math.min(6 / Math.max(...SCENE_NAMES[sceneName].split(' ').map((w) => w.length)), 1));
  for (const b of document.querySelectorAll('[data-pick]')) b.setAttribute('aria-pressed', b.dataset.pick === sceneName);
  document.querySelector(`[name=scene][value=${sceneName}]`).checked = true;
  if (document.body.dataset.screen === 'lobby') document.querySelector(`[name=scene][value=${sceneName}]`).parentNode.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
}
function changeScene(name) {
  if (name === sceneName) return;
  sceneName = name;
  localStorage.setItem('scene', name);
  labelScene();
  stage?.setScene(sceneName); // revealed by a depth scan, near to far
}
for (const r of document.querySelectorAll('[name=scene]')) r.onchange = () => changeScene(r.value);
for (const b of document.querySelectorAll('[data-pick]')) {
  let soon;
  b.onpointerenter = () => { soon = setTimeout(() => stage?.expect(b.dataset.pick), 80); };
  b.onpointerleave = () => clearTimeout(soon);
  b.onclick = () => changeScene(b.dataset.pick);
}
$('scene').onclick = () => {
  const all = Object.keys(SCENE_NAMES);
  changeScene(all[(all.indexOf(sceneName) + 1) % all.length]);
  toast(SCENE_NAMES[sceneName]);
};
labelScene();

// Three.js is the heavy part. The loader covers the page until it is ready.
const loader = createLoader();
let opened = false;
async function openUp() {
  if (opened) return;
  opened = true;
  await loader.finish();
  await stage?.reveal();
  document.body.classList.remove('loading');
  $('main').inert = false;
  if (document.body.dataset.screen === 'home') home.enter(invited && 'join');
}
setTimeout(openUp, 15000); // on a very slow connection the menu comes first and the hands follow
loader.progress(0.12);
import('./stage.js').then(async (m) => {
  loader.progress(0.25);
  const s = await m.createStage($('stage'), onLayout, heroSpot, sceneName, loader.progress);
  stage = s;
  if (import.meta.env.VITE_DEBUG) window.__stage = s; // for test scripts; left out of real builds
  accents = m.ACCENTS;
  s.setMode(document.body.dataset.screen === 'game' ? 'game' : 'hero', document.body.dataset.screen === 'home');
  for (const b of moveButtons) b.querySelector('img').src = s.images[b.dataset.move];
  openUp();
  if (!g?.players.length) return;
  if (g.phase === 'lobby') return showLobby();
  seatHands();
  if (g.phase === 'pick' && g.mine) s.preview(g.mine.move);
}).catch((e) => {
  console.error(e);
  openUp();
  toast("3D hands couldn't load on this device. You can still play.");
  const fallback = { rock: '✊', paper: '✋', scissors: '✌️' };
  for (const b of moveButtons) b.querySelector('img').replaceWith(fallback[b.dataset.move]);
});
