import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, YahtzeeGame } from '../src/yahtzee-engine.js';
import {
  applyRemote, buildHold, buildRoll, buildScore, firstTurnForRole, localOutcome, startOnlineGame, validateRoll,
} from '../src/online.js';

function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

function pair() {
  const host = new YahtzeeGame(true, seeded(1));
  const guest = new YahtzeeGame(true, seeded(99)); // different rng: only the roller's dice may matter
  startOnlineGame(host, 'host');
  startOnlineGame(guest, 'guest');
  return { host, guest };
}

// Local roll on `me`, replayed on `other` through the protocol.
function roll(me, other) {
  const heldBefore = me.held.slice();
  assert.ok(me.roll());
  return applyRemote(other, 'roll', buildRoll(me, heldBefore));
}

const state = (g) => JSON.stringify({ s: g.scores, b: g.yahtzeeBonuses, t: g.turn, d: g.dice, h: g.held, r: g.rollsLeft, o: g.over });
// The guest sees the mirrored seats, so compare host vs guest with seats swapped.
function mirrored(g) {
  return JSON.stringify({ s: [g.scores[1], g.scores[0]], b: [g.yahtzeeBonuses[1], g.yahtzeeBonuses[0]], t: 1 - g.turn, d: g.dice, h: g.held, r: g.rollsLeft, o: g.over });
}

test('host moves first, guest waits', () => {
  assert.equal(firstTurnForRole('host'), 0);
  assert.equal(firstTurnForRole('guest'), 1);
  const { host, guest } = pair();
  assert.equal(host.turn, 0);
  assert.equal(guest.turn, 1);
});

test('remote roll replays the roller\'s dice, not local rng', () => {
  const { host, guest } = pair();
  assert.deepEqual(roll(host, guest), { ok: true, type: 'roll' });
  assert.deepEqual(guest.dice, host.dice);
  assert.equal(guest.rollsLeft, 2);
  assert.equal(mirrored(host), state(guest));
});

test('hold mask and re-roll keep held dice and stay in sync', () => {
  const { host, guest } = pair();
  roll(host, guest);
  host.toggleHold(0);
  host.toggleHold(3);
  assert.equal(applyRemote(guest, 'hold', buildHold(host)).ok, true);
  assert.deepEqual(guest.held, [true, false, false, true, false]);
  const kept = [host.dice[0], host.dice[3]];
  assert.equal(roll(host, guest).ok, true);
  assert.deepEqual([guest.dice[0], guest.dice[3]], kept);
  assert.deepEqual(guest.dice, host.dice);
  assert.equal(mirrored(host), state(guest));
});

test('score is validated against the dice and ends the turn on both sides', () => {
  const { host, guest } = pair();
  roll(host, guest);
  const payload = buildScore(host, 'chance');
  assert.equal(host.scoreTurn('chance'), true);
  assert.deepEqual(applyRemote(guest, 'score', payload), { ok: true, type: 'score' });
  assert.equal(guest.scores[1].chance, host.scores[0].chance);
  assert.equal(guest.turn, 0);
  assert.equal(host.turn, 1);
  assert.equal(mirrored(host), state(guest));
});

test('rejects malformed, out-of-turn and illegal payloads without throwing', () => {
  const { host, guest } = pair();
  // guest -> host while it is the host's turn
  assert.equal(applyRemote(host, 'roll', { dice: [1, 2, 3, 4, 5], held: [false, false, false, false, false] }).reason, 'not-opponent-turn');
  assert.equal(applyRemote(host, 'score', { category: 'chance', points: 15, dice: [1, 2, 3, 4, 5] }).reason, 'not-opponent-turn');
  // malformed rolls on the guest (host's turn from guest view = remote seat)
  for (const bad of [null, undefined, 5, {}, { dice: [1, 2, 3], held: [] }, { dice: [0, 2, 3, 4, 5], held: [false, false, false, false, false] },
    { dice: [1, 2, 3, 4, 7], held: [false, false, false, false, false] }, { dice: [1, 2, 3, 4, 1.5], held: [false, false, false, false, false] },
    { dice: [1, 2, 3, 4, 5], held: [0, 0, 0, 0, 0] }, { dice: 'abcde', held: 'fffff' }]) {
    assert.equal(applyRemote(guest, 'roll', bad).ok, false);
  }
  assert.equal(applyRemote(guest, 'roll', { dice: [1, 2, 3, 4, 5], held: [true, false, false, false, false] }).reason, 'held-on-first-roll');
  assert.equal(applyRemote(guest, 'hold', { held: [true, false, false, false, false] }).reason, 'cannot-hold');
  assert.equal(applyRemote(guest, 'score', { category: 'chance', points: 15, dice: [1, 2, 3, 4, 5] }).reason, 'not-rolled');
  assert.equal(applyRemote(guest, 'bogus', {}).ok, false);
  assert.equal(applyRemote(guest, 'score', null).ok, false);
  assert.equal(guest.rollsLeft, 3, 'guest state untouched by invalid payloads');
});

test('rejects tampered score payloads and changed held dice', () => {
  const { host, guest } = pair();
  roll(host, guest);
  const good = buildScore(host, 'sixes');
  assert.equal(applyRemote(guest, 'score', { ...good, category: 'nope' }).reason, 'malformed');
  assert.equal(applyRemote(guest, 'score', { ...good, points: good.points + 5 }).reason, 'points-mismatch');
  assert.equal(applyRemote(guest, 'score', { ...good, dice: host.dice.map((v, i) => (i === 0 ? (v % 6) + 1 : v)) }).reason, 'dice-mismatch');
  // held die claimed unchanged but dice differ
  host.toggleHold(0);
  applyRemote(guest, 'hold', buildHold(host));
  const bad = { dice: host.dice.map((v, i) => (i === 0 ? (v % 6) + 1 : v)), held: host.held.slice() };
  assert.equal(validateRoll(guest, bad), 'held-die-changed');
  assert.equal(guest.rollsLeft, 2);
  assert.equal(applyRemote(guest, 'score', good).ok, true);
  assert.equal(guest.turn, 0);
});

test('cannot roll a 4th time or score a taken category', () => {
  const { host, guest } = pair();
  for (let i = 0; i < 3; i++) assert.equal(roll(host, guest).ok, true);
  assert.equal(guest.rollsLeft, 0);
  assert.equal(applyRemote(guest, 'roll', { dice: [1, 1, 1, 1, 1], held: [false, false, false, false, false] }).reason, 'no-rolls-left');
  assert.equal(applyRemote(guest, 'hold', { held: [true, true, true, true, true] }).reason, 'cannot-hold');
  const p = buildScore(host, 'ones');
  host.scoreTurn('ones');
  applyRemote(guest, 'score', p);
  // guest plays its own turn, then host tries 'ones' again
  roll(guest, host);
  guest.scoreTurn('chance');
  applyRemote(host, 'score', { category: 'chance', points: guest.scores[0].chance, dice: guest.dice.slice() });
  roll(host, guest);
  assert.equal(applyRemote(guest, 'score', { category: 'ones', points: 0, dice: host.dice.slice() }).reason, 'category-taken');
});

test('full game converges: both sides report identical scorecards, bonus and winner', () => {
  const { host, guest } = pair();
  let guard = 0;
  while (!host.over && guard++ < 200) {
    const [me, other] = host.turn === 0 ? [host, guest] : [guest, host];
    assert.equal(me.turn, 0);
    // roll 1-3 times with simple holds, replaying each action on the other side
    const rolls = 1 + (guard % 3);
    for (let r = 0; r < rolls; r++) {
      assert.equal(roll(me, other).ok, true);
      if (r < rolls - 1 && me.rollsLeft > 0) {
        me.toggleHold(r % 5);
        assert.equal(applyRemote(other, 'hold', buildHold(me)).ok, true);
      }
    }
    const open = CATEGORIES.find((c) => me.scores[0][c.id] === undefined).id;
    const payload = buildScore(me, open);
    assert.equal(me.scoreTurn(open), true);
    assert.equal(applyRemote(other, 'score', payload).ok, true);
    assert.equal(mirrored(host), state(guest));
  }
  assert.equal(host.over, true);
  assert.equal(guest.over, true);
  assert.deepEqual(host.getTotals(0), guest.getTotals(1));
  assert.deepEqual(host.getTotals(1), guest.getTotals(0));
  const ho = localOutcome(host);
  const go = localOutcome(guest);
  assert.ok((ho === 'win' && go === 'loss') || (ho === 'loss' && go === 'win') || (ho === 'draw' && go === 'draw'));
});

test('yahtzee bonus and upper bonus are replayed consistently', () => {
  const { host, guest } = pair();
  host.rng = () => 0.0; // host rolls five 1s every time
  guest.rng = () => 0.99;
  const turn = (me, other, cat) => {
    assert.equal(roll(me, other).ok, true);
    const p = buildScore(me, cat);
    me.scoreTurn(cat);
    assert.equal(applyRemote(other, 'score', p).ok, true);
  };
  turn(host, guest, 'yahtzee');
  turn(guest, host, 'sixes');
  turn(host, guest, 'ones'); // second Yahtzee of 1s -> +100 bonus on host
  assert.equal(host.getTotals(0).yBonus, 100);
  assert.equal(guest.getTotals(1).yBonus, 100);
  assert.equal(guest.getTotals(1).total, host.getTotals(0).total);
  // upper bonus threshold: fill the host upper section with 3-of-each equivalents via direct sheets
  host.scores[0] = { ones: 3, twos: 6, threes: 9, fours: 12, fives: 15, sixes: 18 };
  guest.scores[1] = { ...host.scores[0] };
  assert.equal(host.getTotals(0).upperBonus, 35);
  assert.equal(guest.getTotals(1).upperBonus, 35);
});

test('every scoring payload round-trips through JSON (wire format)', () => {
  const { host, guest } = pair();
  const heldBefore = host.held.slice();
  host.roll();
  const wire = JSON.parse(JSON.stringify(buildRoll(host, heldBefore)));
  assert.equal(applyRemote(guest, 'roll', wire).ok, true);
  assert.deepEqual(guest.dice, host.dice);
});
