// Pure helpers for Yahtzee online (P2P) play: role mapping and validation/application of remote payloads.
// Local seat is always player 0 in the engine; the remote player is seat 1 (the engine's "AI" seat).
// The roller is authoritative: it rolls, then sends the dice outcome; the other side replays it.
import { CATEGORIES, scoreCategory } from './yahtzee-engine.js';

const CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id));

export function firstTurnForRole(role) {
  return role === 'host' ? 0 : 1; // host moves first; guest waits (remote seat = 1)
}

export function roleLabel(role) {
  return role === 'host' ? 'You roll first' : 'Opponent rolls first';
}

// Fresh game with the first turn set from the local player's role.
export function startOnlineGame(game, role) {
  game.reset(true);
  game.turn = firstTurnForRole(role);
}

export function isDiceArray(dice) {
  return Array.isArray(dice) && dice.length === 5 && dice.every((d) => Number.isInteger(d) && d >= 1 && d <= 6);
}

export function isHeldMask(held) {
  return Array.isArray(held) && held.length === 5 && held.every((h) => typeof h === 'boolean');
}

export function buildRoll(game, heldBefore) {
  return { dice: game.dice.slice(), held: heldBefore.slice() };
}

export function buildHold(game) {
  return { held: game.held.slice() };
}

export function buildScore(game, category) {
  return { category, points: scoreCategory(category, game.dice), dice: game.dice.slice() };
}

function canRemoteAct(game) {
  return !game.over && game.turn === 1;
}

export function validateRoll(game, d) {
  if (!canRemoteAct(game)) return 'not-opponent-turn';
  if (!d || !isDiceArray(d.dice) || !isHeldMask(d.held)) return 'malformed';
  if (game.rollsLeft <= 0) return 'no-rolls-left';
  if (!game.hasRolledThisTurn) {
    if (d.held.some(Boolean)) return 'held-on-first-roll';
  } else {
    for (let i = 0; i < 5; i++) {
      if (d.held[i] && d.dice[i] !== game.dice[i]) return 'held-die-changed';
    }
  }
  return null;
}

export function validateHold(game, d) {
  if (!canRemoteAct(game)) return 'not-opponent-turn';
  if (!d || !isHeldMask(d.held)) return 'malformed';
  if (!game.hasRolledThisTurn || game.rollsLeft === 0) return 'cannot-hold';
  return null;
}

export function validateScore(game, d) {
  if (!canRemoteAct(game)) return 'not-opponent-turn';
  if (!d || typeof d.category !== 'string' || !CATEGORY_IDS.has(d.category)) return 'malformed';
  if (!game.hasRolledThisTurn) return 'not-rolled';
  if (game.scores[1][d.category] !== undefined) return 'category-taken';
  if (!isDiceArray(d.dice) || d.dice.some((v, i) => v !== game.dice[i])) return 'dice-mismatch';
  if (d.points !== scoreCategory(d.category, game.dice)) return 'points-mismatch';
  return null;
}

// Validates and applies one remote message to the engine. Never throws.
export function applyRemote(game, t, d) {
  try {
    if (t === 'roll') {
      const err = validateRoll(game, d);
      if (err) return { ok: false, reason: err };
      game.held = d.held.slice();
      if (!game.roll(d.dice)) return { ok: false, reason: 'rejected' };
      return { ok: true, type: 'roll' };
    }
    if (t === 'hold') {
      const err = validateHold(game, d);
      if (err) return { ok: false, reason: err };
      game.held = d.held.slice();
      return { ok: true, type: 'hold' };
    }
    if (t === 'score') {
      const err = validateScore(game, d);
      if (err) return { ok: false, reason: err };
      if (!game.scoreTurn(d.category)) return { ok: false, reason: 'rejected' };
      return { ok: true, type: 'score' };
    }
    return { ok: false, reason: 'unknown-type' };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

// Outcome from the local player's perspective: 'win' | 'loss' | 'draw'.
export function localOutcome(game) {
  const mine = game.getTotals(0).total;
  const theirs = game.getTotals(1).total;
  return mine === theirs ? 'draw' : mine > theirs ? 'win' : 'loss';
}
