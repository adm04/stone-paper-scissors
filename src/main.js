import '@fontsource/bowlby-one';
import '@fontsource-variable/karla';
import './style.css';
import { MOVES, LABEL, VERB, compare, commitment, randomId } from './rules.js';
import { hostRoom, joinRoom, botRoom, cleanCode } from './net.js';
import { sfx, isMuted, toggleMute } from './sound.js';

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const moveButtons = [...document.querySelectorAll('[data-move]')];

let stage = null; // stays null if WebGL is unavailable; the game still works without it
let link = null;
let epoch = 0; // bumped whenever an in-flight animation must be abandoned
let g = null;

const freshGame = (role, target) => ({
  role, target, rid: 1, myScore: 0, opScore: 0, opName: 'Friend',
  phase: 'wait', // wait | pick | locked | reveal | over
  mine: null, theirs: {}, iWant: false, theyWant: false, connected: false,
});

// ---------- UI ----------
const screen = (s) => { document.body.dataset.screen = s; };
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
function emoji(char, from) {
  const e = document.createElement('div');
  e.className = `emoji from-${from}`;
  e.textContent = char;
  $('shout').append(e);
  setTimeout(() => e.remove(), 1600);
}
function showScores(bump) {
  $('meName').textContent = myName();
  $('opName').textContent = g.opName;
  $('meScore').textContent = g.myScore;
  $('opScore').textContent = g.opScore;
  $('targetLabel').textContent = `First to ${g.target}`;
  if (bump) {
    const el = $(bump);
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }
}
const prompt = (t) => { $('prompt').textContent = t; };
function refresh() {
  const over = g.phase === 'over';
  $('moves').hidden = over;
  $('rematch').hidden = !over;
  $('rematch').disabled = g.iWant || !g.connected;
  for (const b of moveButtons) {
    b.disabled = g.phase !== 'pick' || !g.connected;
    b.classList.toggle('picked', g.mine?.move === b.dataset.move);
  }
  if (!g.connected) prompt(`${g.opName} lost connection. Waiting for them to come back…`);
  else if (over) prompt(g.iWant ? `Waiting for ${g.opName}…` : g.theyWant ? `${g.opName} wants a rematch` : 'Good game');
  else if (g.phase === 'pick') prompt(g.theirs.hash ? `${g.opName} is ready. Your move` : 'Pick your move');
  else if (g.phase === 'locked') prompt(`Locked in. Waiting for ${g.opName}…`);
  else prompt(`Round ${g.myScore + g.opScore + 1}`);
}

const myName = () => $('name').value.trim() || 'Player';
const cleanName = (n) => (typeof n === 'string' && n.trim().slice(0, 14)) || 'Friend';
const isOver = () => g.myScore >= g.target || g.opScore >= g.target;

// ---------- Game ----------
function enterRound() {
  g.mine = null;
  g.phase = isOver() ? 'over' : 'pick';
  if (g.phase === 'over') {
    const won = g.myScore > g.opScore;
    shout(won ? 'You win the match!' : `${g.opName} wins the match`, won ? 'win' : '', true);
  } else {
    shout('');
    stage?.idle();
  }
  refresh();
}

/** (Re)start the current round from an agreed state. Used on join, reconnect and rematch. */
function begin() {
  epoch++;
  g.theirs = {};
  g.iWant = g.theyWant = false;
  g.connected = true;
  screen('game');
  showScores();
  stage?.idle();
  enterRound();
}
function hostSync() {
  link.send({ t: 'sync', name: myName(), target: g.target, rid: g.rid, host: g.myScore, guest: g.opScore });
  begin();
}

async function pick(move) {
  if (g?.phase !== 'pick' || !g.connected) return;
  const game = g, at = epoch, nonce = randomId();
  g.phase = 'locked';
  g.mine = { move, nonce };
  sfx.pick();
  stage?.preview(move);
  refresh();
  const hash = await commitment(g.role, g.rid, move, nonce);
  if (game !== g || at !== epoch) return;
  g.mine.sent = true;
  link.send({ t: 'commit', rid: g.rid, hash });
  tryReveal();
}

// Neither move is sent until both players have committed to one.
function tryReveal() {
  if (!g.mine?.sent || g.mine.revealed || !g.theirs.hash) return;
  g.mine.revealed = true;
  link.send({ t: 'reveal', rid: g.rid, move: g.mine.move, nonce: g.mine.nonce });
}

async function onReveal(m) {
  if (m.rid !== g.rid || !g.mine?.revealed || g.phase !== 'locked' || !MOVES.includes(m.move)) return;
  const game = g, at = epoch;
  const alive = () => game === g && at === epoch;
  const hash = await commitment(g.role === 'host' ? 'guest' : 'host', g.rid, m.move, m.nonce);
  if (!alive() || g.phase !== 'locked') return;
  if (hash !== g.theirs.hash) {
    toast(`${g.opName}'s move did not match what they locked in.`);
    return leave();
  }
  const mine = g.mine.move, theirs = m.move, outcome = compare(mine, theirs);
  g.phase = 'reveal';
  refresh();
  // Settle the state now, so a dropped connection mid-animation can't lose the point.
  g.rid++;
  g.theirs = {};
  if (outcome > 0) g.myScore++;
  if (outcome < 0) g.opScore++;

  const words = ['Stone', 'Paper', 'Scissors', 'Shoot!'];
  const beat = (i) => { shout(words[i]); i < 3 ? sfx.pump(i) : sfx.shoot(); };
  if (stage) await stage.throwHands(mine, theirs, beat, alive);
  else for (let i = 0; i < 4 && alive(); i++) { beat(i); await wait(450); }
  if (!alive()) return;

  const winner = outcome > 0 ? mine : theirs, loser = outcome > 0 ? theirs : mine;
  shout(outcome > 0 ? 'You win!' : outcome < 0 ? 'You lose' : 'Draw!', outcome > 0 ? 'win' : '', true);
  prompt(outcome ? `${LABEL[winner]} ${VERB[winner]} ${LABEL[loser].toLowerCase()}` : `Both threw ${LABEL[mine].toLowerCase()}`);
  await stage?.finish(outcome, winner, alive);
  if (!alive()) return;
  showScores(outcome > 0 ? 'meScore' : outcome < 0 ? 'opScore' : null);
  outcome > 0 ? sfx.win() : outcome < 0 ? sfx.lose() : sfx.draw();
  await wait(1700);
  if (alive()) enterRound();
}

function tryRematch() {
  if (g.role !== 'host' || !g.iWant || !g.theyWant || g.phase !== 'over') return;
  g.rid++;
  g.myScore = g.opScore = 0;
  hostSync();
}

const int = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;

function handlers() {
  return {
    ready(code) {
      $('roomCode').textContent = code;
      $('shareBlock').hidden = false;
      if (!g.connected) $('lobbyStatus').textContent = 'Waiting for your friend. Send them the link or this code.';
    },
    status(text) { if (document.body.dataset.screen === 'lobby') $('lobbyStatus').textContent = text; },
    fatal(text) { toast(text); leave(); },
    open(isNew) {
      if (g.role === 'guest') link.send({ t: 'hello', name: myName() });
      else if (isNew) { g.rid++; g.myScore = g.opScore = 0; }
    },
    lost() {
      g.connected = false;
      epoch++; // the round restarts once they are back
      g.phase = 'wait';
      shout('');
      stage?.idle();
      refresh();
    },
    message(m) {
      switch (m.t) {
        case 'hello':
          if (g.role !== 'host') return;
          g.opName = cleanName(m.name);
          return hostSync();
        case 'sync':
          if (g.role !== 'guest' || !int(m.target, 99) || !int(m.host, 99) || !int(m.guest, 99) || !Number.isInteger(m.rid)) return;
          Object.assign(g, { opName: cleanName(m.name), target: m.target, rid: m.rid, myScore: m.guest, opScore: m.host });
          return begin();
        case 'commit':
          if (m.rid !== g.rid || g.theirs.hash || typeof m.hash !== 'string') return;
          g.theirs.hash = m.hash;
          tryReveal();
          if (g.phase === 'pick') refresh();
          return;
        case 'reveal': return onReveal(m);
        case 'rematch':
          g.theyWant = true;
          if (g.phase === 'over') refresh();
          return tryRematch();
        case 'react':
          if (REACTIONS.includes(m.e)) emoji(m.e, 'op');
          return;
        case 'full': toast('That room already has two players.'); return leave();
        case 'bye': toast(`${g.opName} left the game.`); return leave();
      }
    },
  };
}

function start(role, target, open) {
  if (!crypto.subtle) return toast('Open this page over HTTPS to play.');
  localStorage.setItem('name', $('name').value.trim());
  link?.close();
  epoch++;
  g = freshGame(role, target);
  // A link can still deliver a last message after its game has ended; ignore those.
  const game = g;
  const live = Object.entries(handlers()).map(([k, fn]) => [k, (...args) => { if (g === game) fn(...args); }]);
  link = open(Object.fromEntries(live));
}
function leave() {
  link?.close();
  link = null;
  epoch++;
  g = null;
  shout('');
  stage?.idle();
  history.replaceState(null, '', location.pathname);
  setInvite('');
  screen('home');
}

// ---------- Wiring ----------
function setInvite(code) {
  $('inviteBlock').hidden = !code;
  $('createBlock').hidden = !!code;
  $('inviteText').hidden = !code;
  $('inviteText').textContent = code ? `You've been challenged in room ${code}.` : '';
}
const chosenTarget = () => Number(document.querySelector('[name=target]:checked').value);

function join(code) {
  if (code.length !== 5) return toast('Room codes have 5 characters.');
  $('shareBlock').hidden = true;
  $('lobbyStatus').textContent = `Connecting to room ${code}…`;
  screen('lobby');
  start('guest', 3, (h) => joinRoom(code, h));
}
$('create').onclick = () => {
  $('shareBlock').hidden = true;
  $('lobbyStatus').textContent = 'Setting up your room…';
  screen('lobby');
  start('host', chosenTarget(), hostRoom);
};
$('joinForm').onsubmit = (e) => { e.preventDefault(); join(cleanCode($('code').value)); };
const invited = cleanCode(new URLSearchParams(location.search).get('room') || '');
$('accept').onclick = () => join(invited);
$('ownRoom').onclick = () => { history.replaceState(null, '', location.pathname); setInvite(''); };
$('practice').onclick = () => start('host', chosenTarget(), botRoom);
$('cancel').onclick = $('leave').onclick = leave;
$('rematch').onclick = () => {
  if (g.iWant) return;
  g.iWant = true;
  link.send({ t: 'rematch' });
  refresh();
  tryRematch();
};

const canShare = !!navigator.share && matchMedia('(pointer: coarse)').matches;
if (canShare) $('share').textContent = 'Send invite link';
$('share').onclick = async () => {
  const url = `${location.origin}${location.pathname}?room=${$('roomCode').textContent}`;
  try {
    if (canShare) await navigator.share({ title: 'Stone Paper Scissors', text: 'Stone paper scissors. You and me, now.', url });
    else { await navigator.clipboard.writeText(url); toast('Link copied. Send it to your friend.'); }
  } catch (e) {
    if (e.name !== 'AbortError') toast(url);
  }
};

for (const b of moveButtons) b.onclick = () => pick(b.dataset.move);
addEventListener('keydown', (e) => {
  if (document.body.dataset.screen === 'game' && !e.repeat && MOVES[e.key - 1]) pick(MOVES[e.key - 1]);
});

const reactButtons = [...$('reacts').children];
const REACTIONS = reactButtons.map((b) => b.textContent);
let lastReact = 0;
for (const b of reactButtons) b.onclick = () => {
  if (!g?.connected || Date.now() - lastReact < 400) return;
  lastReact = Date.now();
  emoji(b.textContent, 'me');
  link.send({ t: 'react', e: b.textContent });
};
const muteLabel = () => { $('mute').textContent = isMuted() ? 'Sound off' : 'Sound on'; };
$('mute').onclick = () => { toggleMute(); muteLabel(); };
muteLabel();

$('name').value = localStorage.getItem('name') || '';
setInvite(invited);

// Babylon.js is the heavy part, so load it after the menu is on screen.
import('./stage.js').then((m) => m.createStage($('stage'))).then((s) => {
  stage = s;
  for (const b of moveButtons) b.querySelector('img').src = s.images[b.dataset.move];
  if (g?.phase === 'locked') s.preview(g.mine.move);
}).catch((e) => {
  console.error(e);
  toast("3D hands couldn't load on this device. You can still play.");
  const fallback = { rock: '✊', paper: '✋', scissors: '✌️' };
  for (const b of moveButtons) b.querySelector('img').replaceWith(fallback[b.dataset.move]);
});
