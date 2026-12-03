import './style.css';
import './focus.js';
import Peer from 'peerjs';
import { P2PSession, readJoinCodeFromUrl } from './p2p-core.js';
import { mountP2PPanel } from './p2p-ui.js';
import { showEndgame, hideEndgame } from './endgame.js';
import { sfx } from './sfx.js';
import { CATEGORIES, YahtzeeGame, chooseYahtzeeCategory, chooseYahtzeeHolds, scoreCategory } from './yahtzee-engine.js';
import { YahtzeeRenderer } from './renderer.js';
import { applyRemote, buildHold, buildRoll, buildScore, localOutcome, roleLabel, startOnlineGame } from './online.js';
import { TRAY_THEMES, loadThemePrefs, saveThemePrefs } from './themes.js';

let prefs = loadThemePrefs();
const game = new YahtzeeGame(true);
let rolling = false;
let endgameShown = false;
let playMode = 'ai'; // 'ai' | 'online'
let myRole = 'host';
let epoch = 0; // bumped on every (re)start so stale animations do not repaint old dice
const remoteQueue = [];

const statusPill = document.getElementById('status-pill');
const scorePill = document.getElementById('score-pill');
const upperBonusEl = document.getElementById('upper-bonus');
const scorecardEl = document.getElementById('scorecard');
const btnRoll = document.getElementById('btn-roll');
const themeTray = document.getElementById('theme-tray');

const p2p = new P2PSession({ gameId: 'yahtzee3d', PeerCtor: Peer });
const p2pPanel = mountP2PPanel(document.getElementById('p2p-panel'), p2p, { roleHint: roleLabel });
const toastEl = document.getElementById('toast');
let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2600);
}

// Scoring sound: Yahtzee -> chime+cash, zero -> bad, otherwise good (pitch rises with the points). `mine` softens the opponent's.
function sfxScore(catId, value, mine = true) {
  const v = mine ? 1 : 0.55;
  if (catId === 'yahtzee' && value === 50) { sfx.play('chime', { vol: v }); sfx.play('cash', { vol: v, delay: 0.15 }); }
  else if (value === 0) sfx.play('bad', { vol: v });
  else sfx.play('good', { vol: v, rate: value >= 25 ? 1.15 : 1 });
}

const online = () => playMode === 'online';
const oppName = () => (online() ? 'Opponent' : 'AI');
const isMyTurn = () => !game.over && game.turn === 0 && (!online() || p2p.connected);

const renderer = new YahtzeeRenderer(document.getElementById('board'), prefs, (idx) => {
  if (rolling || !isMyTurn()) return;
  if (game.toggleHold(idx)) {
    sfx.play(game.held[idx] ? 'select' : 'deselect');
    renderer.syncDice(game.dice, game.held);
    if (online()) p2p.send('hold', buildHold(game));
  }
});
renderer.renderLoop();
window.addEventListener('resize', () => renderer.resize());

async function doRoll() {
  if (rolling || !isMyTurn() || game.rollsLeft <= 0) return;
  const token = epoch;
  const heldBefore = game.held.slice();
  rolling = true;
  game.roll();
  if (online()) p2p.send('roll', buildRoll(game, heldBefore));
  render();
  sfx.play('dice');
  await renderer.animateRoll(game.dice, game.held);
  sfx.play('bounce', { vol: 0.5, rate: 1.1 });
  rolling = false;
  if (token !== epoch) renderer.syncDice(game.dice, game.held);
  render();
  drainRemote();
}

function scoreLocal(catId) {
  if (rolling || !isMyTurn()) return;
  const payload = online() ? buildScore(game, catId) : null;
  const value = scoreCategory(catId, game.dice);
  if (!game.scoreTurn(catId)) return;
  sfxScore(catId, value);
  if (payload) p2p.send('score', payload);
  renderer.syncDice(game.dice, game.held);
  render();
  if (!online()) runAITurn();
}

// Remote messages run through the same render/animation path as local actions; queued while animating.
async function drainRemote() {
  while (remoteQueue.length && !rolling && online()) {
    const { t, d } = remoteQueue.shift();
    const preValue = t === 'score' && d && d.category ? scoreCategory(d.category, game.dice) : null;
    const res = applyRemote(game, t, d);
    if (!res.ok) continue;
    if (res.type === 'roll') {
      const token = epoch;
      rolling = true;
      render();
      sfx.play('dice');
      await renderer.animateRoll(game.dice, game.held);
      sfx.play('bounce', { vol: 0.5, rate: 1.1 });
      rolling = false;
      if (token !== epoch) renderer.syncDice(game.dice, game.held);
    } else {
      if (res.type === 'hold') sfx.play('click', { vol: 0.5 });
      else if (res.type === 'score') { sfxScore(d.category, preValue, false); sfx.play('turn', { vol: 0.7, delay: 0.25 }); }
      renderer.syncDice(game.dice, game.held);
    }
    render();
  }
}

async function runAITurn() {
  if (game.over || game.turn !== 1) return;
  rolling = true;
  for (let r = 0; r < 3; r++) {
    game.roll();
    render();
    sfx.play('dice', { vol: 0.8 });
    await renderer.animateRoll(game.dice, game.held);
    sfx.play('bounce', { vol: 0.4, rate: 1.1 });
    if (r < 2) game.held = chooseYahtzeeHolds(game.dice);
  }
  const cat = chooseYahtzeeCategory(game, 1);
  if (cat) {
    const value = scoreCategory(cat, game.dice);
    if (game.scoreTurn(cat)) { sfxScore(cat, value, false); if (!game.over) sfx.play('turn', { vol: 0.7, delay: 0.25 }); }
  }
  rolling = false;
  render();
}

function render() {
  const t0 = game.getTotals(0);
  const t1 = game.getTotals(1);
  const opp = oppName();
  scorePill.textContent = `You: ${t0.total} · ${opp}: ${t1.total}`;
  upperBonusEl.textContent = `Upper: ${t0.upper}/63 ${t0.upperBonus ? '✓+35' : '(+35)'}`;

  if (game.over) {
    const outcome = localOutcome(game);
    statusPill.textContent = outcome === 'win' ? `🏆 You win ${t0.total}–${t1.total}!` : outcome === 'draw' ? `Tie ${t0.total}–${t1.total}` : `${opp} wins ${t1.total}–${t0.total}`;
    if (!endgameShown) {
      endgameShown = true;
      showEndgame({
        container: document.getElementById('board').parentElement,
        outcome,
        title: outcome === 'draw' ? 'Tie Game!' : outcome === 'win' ? 'You Win!' : `${opp} Wins`,
        subtitle: outcome === 'draw' ? 'Deadlocked on the scorecard.' : outcome === 'win' ? 'You topped the scorecard!' : `${online() ? 'Your opponent' : 'The AI'} edged ahead.`,
        stats: [
          { label: 'Your Score', value: String(t0.total) },
          { label: `${opp} Score`, value: String(t1.total) },
        ],
        onPlayAgain: () => document.getElementById('btn-reset').click(),
      });
    }
  } else {
    endgameShown = false;
    if (online() && !p2p.connected) {
      statusPill.textContent = p2p.state === 'closed' || p2p.state === 'error' ? 'Disconnected — host or join again' : 'Online — host or join a game';
    } else {
      statusPill.textContent = game.turn === 0 ? `Your turn · ${game.rollsLeft} rolls left` : `${opp} rolling…`;
    }
  }
  btnRoll.disabled = rolling || !isMyTurn() || game.rollsLeft <= 0;

  scorecardEl.innerHTML = '';
  for (const cat of CATEGORIES) {
    const val0 = game.scores[0][cat.id];
    const val1 = game.scores[1][cat.id];
    const preview = val0 === undefined && isMyTurn() && game.hasRolledThisTurn ? scoreCategory(cat.id, game.dice) : null;

    const row = document.createElement('div');
    row.className = 'flex items-center justify-between rounded-lg bg-white/5 px-2.5 py-1';
    const left = document.createElement('span');
    left.textContent = cat.name;
    const right = document.createElement('div');
    right.className = 'flex items-center gap-2 mono';

    if (val0 !== undefined) {
      right.innerHTML = `<span class="text-emerald-300 font-bold">${val0}</span><span class="text-zinc-500 text-[10px]">${opp}:${val1 ?? '—'}</span>`;
    } else if (preview !== null) {
      const btn = document.createElement('button');
      btn.className = 'btn-primary btn-xs py-0.5 px-2 text-[11px]';
      btn.textContent = `+${preview}`;
      btn.dataset.sfx = 'off';
      btn.addEventListener('click', () => scoreLocal(cat.id));
      right.appendChild(btn);
    } else {
      right.innerHTML = `<span class="text-zinc-500">—</span><span class="text-zinc-500 text-[10px]">${opp}:${val1 ?? '—'}</span>`;
    }
    row.append(left, right);
    scorecardEl.appendChild(row);
  }
}

btnRoll.dataset.sfx = 'off';
btnRoll.addEventListener('click', doRoll);
function startNewGame({ remote = false } = {}) {
  hideEndgame(document.getElementById('board').parentElement);
  endgameShown = false;
  epoch++;
  remoteQueue.length = 0;
  if (online()) startOnlineGame(game, myRole);
  else game.reset(true);
  renderer.syncDice(game.dice, game.held);
  if (online() && !remote && p2p.connected) p2p.send('newgame', null);
  render();
  if (!remote || online()) sfx.play('shuffle', { vol: 0.8 });
}

document.getElementById('btn-reset').addEventListener('click', () => { if (!rolling) startNewGame(); });
window.addEventListener('keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); doRoll(); } });

for (const t of TRAY_THEMES) {
  const o = document.createElement('option'); o.value = t.id; o.textContent = t.name; if (t.id === prefs.trayId) o.selected = true; themeTray.appendChild(o);
}
themeTray.addEventListener('change', () => { prefs.trayId = themeTray.value; saveThemePrefs(prefs); renderer.setTheme(prefs.trayId); });

for (const tab of document.querySelectorAll('[data-tab]')) {
  tab.addEventListener('click', () => {
    const t = tab.dataset.tab;
    document.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === tab)));
    document.getElementById('panel-play').classList.toggle('hidden', t !== 'play');
    document.getElementById('panel-rules').classList.toggle('hidden', t !== 'rules');
    document.getElementById('panel-rules').classList.toggle('flex', t === 'rules');
  });
}

// Online (P2P) session
p2p.on('connect', ({ role }) => {
  myRole = role;
  rolling = false;
  startNewGame({ remote: true });
  showToast(role === 'host' ? 'Connected — you roll first' : 'Connected — your opponent rolls first');
});
p2p.on('message', ({ t, d }) => {
  if (!online()) return;
  if (t === 'newgame') {
    startNewGame({ remote: true });
    showToast('Opponent started a new game');
  } else if (t === 'roll' || t === 'hold' || t === 'score') {
    remoteQueue.push({ t, d });
    drainRemote();
  }
});
p2p.on('disconnect', ({ reason }) => {
  if (online() && reason !== 'local') showToast('Opponent disconnected');
  remoteQueue.length = 0;
  render();
});
p2p.on('state', () => { if (online()) render(); });

const modeAiBtn = document.getElementById('mode-ai');
const modeP2pBtn = document.getElementById('mode-p2p');
function setPlayMode(mode) {
  if (mode === playMode) return;
  if (rolling) { showToast('Wait for the current roll to finish'); return; }
  if (playMode === 'online' && p2p.active) p2p.close();
  playMode = mode;
  modeAiBtn.setAttribute('aria-pressed', String(mode === 'ai'));
  modeP2pBtn.setAttribute('aria-pressed', String(mode === 'online'));
  p2pPanel.setVisible(mode === 'online');
  myRole = 'host';
  startNewGame({ remote: true });
  showToast(mode === 'online' ? 'Online mode — host a game or join with a code' : 'Switched to vs AI');
}
modeAiBtn.addEventListener('click', () => setPlayMode('ai'));
modeP2pBtn.addEventListener('click', () => setPlayMode('online'));

renderer.syncDice(game.dice, game.held);
render();

// Automation hook used by end-to-end tests (only active with ?e2e in the URL).
if (new URLSearchParams(window.location.search).has('e2e')) {
  window.__gf3d = {
    p2p,
    game,
    getMode: () => playMode,
    getRole: () => myRole,
    roll: () => doRoll(),
    toggleHold: (i) => { if (!rolling && isMyTurn() && game.toggleHold(i)) { sfx.play(game.held[i] ? 'select' : 'deselect'); renderer.syncDice(game.dice, game.held); p2p.send('hold', buildHold(game)); } },
    score: (c) => scoreLocal(c),
    isBusy: () => rolling,
  };
}

const initialJoinCode = readJoinCodeFromUrl(window.location.search);
if (initialJoinCode) {
  setPlayMode('online');
  p2p.join(initialJoinCode);
}
