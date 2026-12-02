import './style.css';
import { showEndgame, hideEndgame } from './endgame.js';
import { CATEGORIES, YahtzeeGame, chooseYahtzeeCategory, chooseYahtzeeHolds, scoreCategory } from './yahtzee-engine.js';
import { YahtzeeRenderer } from './renderer.js';
import { TRAY_THEMES, loadThemePrefs, saveThemePrefs } from './themes.js';

let prefs = loadThemePrefs();
const game = new YahtzeeGame(true);
let rolling = false;
let endgameShown = false;

const statusPill = document.getElementById('status-pill');
const scorePill = document.getElementById('score-pill');
const upperBonusEl = document.getElementById('upper-bonus');
const scorecardEl = document.getElementById('scorecard');
const btnRoll = document.getElementById('btn-roll');
const themeTray = document.getElementById('theme-tray');

const renderer = new YahtzeeRenderer(document.getElementById('board'), prefs, (idx) => {
  if (rolling || game.turn !== 0) return;
  if (game.toggleHold(idx)) { renderer.syncDice(game.dice, game.held); }
});
renderer.renderLoop();
window.addEventListener('resize', () => renderer.resize());

async function doRoll() {
  if (rolling || game.over || game.turn !== 0 || game.rollsLeft <= 0) return;
  rolling = true;
  game.roll();
  render();
  await renderer.animateRoll(game.dice, game.held);
  rolling = false;
  render();
}

async function runAITurn() {
  if (game.over || game.turn !== 1) return;
  rolling = true;
  for (let r = 0; r < 3; r++) {
    game.roll();
    render();
    await renderer.animateRoll(game.dice, game.held);
    if (r < 2) game.held = chooseYahtzeeHolds(game.dice);
  }
  const cat = chooseYahtzeeCategory(game, 1);
  if (cat) game.scoreTurn(cat);
  rolling = false;
  render();
}

function render() {
  const t0 = game.getTotals(0);
  const t1 = game.getTotals(1);
  scorePill.textContent = `You: ${t0.total} · AI: ${t1.total}`;
  upperBonusEl.textContent = `Upper: ${t0.upper}/63 ${t0.upperBonus ? '✓+35' : '(+35)'}`;

  if (game.over) {
    statusPill.textContent = t0.total >= t1.total ? `🏆 You win ${t0.total}–${t1.total}!` : `AI wins ${t1.total}–${t0.total}`;
    if (!endgameShown) {
      endgameShown = true;
      const humanWon = t0.total > t1.total;
      const isDraw = t0.total === t1.total;
      showEndgame({
        container: document.getElementById('board').parentElement,
        outcome: isDraw ? 'draw' : humanWon ? 'win' : 'loss',
        title: isDraw ? 'Tie Game!' : humanWon ? 'You Win!' : 'AI Wins',
        subtitle: isDraw ? 'Deadlocked on the scorecard.' : humanWon ? 'You topped the scorecard!' : 'The AI edged ahead.',
        stats: [
          { label: 'Your Score', value: String(t0.total) },
          { label: 'AI Score', value: String(t1.total) },
        ],
        onPlayAgain: () => document.getElementById('btn-reset').click(),
      });
    }
  } else {
    endgameShown = false;
    statusPill.textContent = game.turn === 0 ? `Your turn · ${game.rollsLeft} rolls left` : 'AI rolling…';
  }
  btnRoll.disabled = rolling || game.over || game.turn !== 0 || game.rollsLeft <= 0;

  scorecardEl.innerHTML = '';
  for (const cat of CATEGORIES) {
    const val0 = game.scores[0][cat.id];
    const val1 = game.scores[1][cat.id];
    const preview = val0 === undefined && game.turn === 0 && game.hasRolledThisTurn ? scoreCategory(cat.id, game.dice) : null;

    const row = document.createElement('div');
    row.className = 'flex items-center justify-between rounded-lg bg-white/5 px-2.5 py-1';
    const left = document.createElement('span');
    left.textContent = cat.name;
    const right = document.createElement('div');
    right.className = 'flex items-center gap-2 mono';

    if (val0 !== undefined) {
      right.innerHTML = `<span class="text-emerald-300 font-bold">${val0}</span><span class="text-zinc-500 text-[10px]">AI:${val1 ?? '—'}</span>`;
    } else if (preview !== null) {
      const btn = document.createElement('button');
      btn.className = 'btn-primary btn-xs py-0.5 px-2 text-[11px]';
      btn.textContent = `+${preview}`;
      btn.addEventListener('click', () => {
        if (rolling) return;
        if (game.scoreTurn(cat.id)) { render(); runAITurn(); }
      });
      right.appendChild(btn);
    } else {
      right.innerHTML = `<span class="text-zinc-500">—</span><span class="text-zinc-500 text-[10px]">AI:${val1 ?? '—'}</span>`;
    }
    row.append(left, right);
    scorecardEl.appendChild(row);
  }
}

btnRoll.addEventListener('click', doRoll);
document.getElementById('btn-reset').addEventListener('click', () => { if (!rolling) { hideEndgame(document.getElementById('board').parentElement); endgameShown = false; game.reset(true); renderer.syncDice(game.dice, game.held); render(); } });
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

renderer.syncDice(game.dice, game.held);
render();
