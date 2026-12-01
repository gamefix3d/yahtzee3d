export const CATEGORIES = [
  { id: 'ones', name: 'Ones', section: 'upper' },
  { id: 'twos', name: 'Twos', section: 'upper' },
  { id: 'threes', name: 'Threes', section: 'upper' },
  { id: 'fours', name: 'Fours', section: 'upper' },
  { id: 'fives', name: 'Fives', section: 'upper' },
  { id: 'sixes', name: 'Sixes', section: 'upper' },
  { id: 'threeKind', name: '3 of a Kind', section: 'lower' },
  { id: 'fourKind', name: '4 of a Kind', section: 'lower' },
  { id: 'fullHouse', name: 'Full House', section: 'lower' },
  { id: 'smStraight', name: 'Sm Straight', section: 'lower' },
  { id: 'lgStraight', name: 'Lg Straight', section: 'lower' },
  { id: 'yahtzee', name: 'Yahtzee', section: 'lower' },
  { id: 'chance', name: 'Chance', section: 'lower' },
];

export function scoreCategory(catId, dice) {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  let sum = 0;
  for (const d of dice) { counts[d]++; sum += d; }

  switch (catId) {
    case 'ones': return counts[1] * 1;
    case 'twos': return counts[2] * 2;
    case 'threes': return counts[3] * 3;
    case 'fours': return counts[4] * 4;
    case 'fives': return counts[5] * 5;
    case 'sixes': return counts[6] * 6;
    case 'threeKind': return counts.some((c) => c >= 3) ? sum : 0;
    case 'fourKind': return counts.some((c) => c >= 4) ? sum : 0;
    case 'fullHouse': return counts.some((c) => c === 3) && counts.some((c) => c === 2) ? 25 : 0;
    case 'smStraight': {
      const has = (a, b, c, d) => counts[a] && counts[b] && counts[c] && counts[d];
      return has(1, 2, 3, 4) || has(2, 3, 4, 5) || has(3, 4, 5, 6) ? 30 : 0;
    }
    case 'lgStraight': {
      const has = (a, b, c, d, e) => counts[a] && counts[b] && counts[c] && counts[d] && counts[e];
      return has(1, 2, 3, 4, 5) || has(2, 3, 4, 5, 6) ? 40 : 0;
    }
    case 'yahtzee': return counts.some((c) => c === 5) ? 50 : 0;
    case 'chance': return sum;
    default: return 0;
  }
}

export class YahtzeeGame {
  constructor(vsAI = true, rng = Math.random) {
    this.vsAI = vsAI;
    this.rng = rng;
    this.reset(vsAI);
  }

  reset(vsAI = this.vsAI) {
    this.vsAI = vsAI;
    const n = vsAI ? 2 : 1;
    this.scores = Array.from({ length: n }, () => ({}));
    this.yahtzeeBonuses = Array(n).fill(0);
    this.turn = 0;
    this.dice = [1, 2, 3, 4, 5];
    this.held = [false, false, false, false, false];
    this.rollsLeft = 3;
    this.hasRolledThisTurn = false;
    this.over = false;
  }

  roll(forcedDice = null) {
    if (this.over || this.rollsLeft <= 0) return false;
    for (let i = 0; i < 5; i++) {
      if (!this.held[i] || !this.hasRolledThisTurn) {
        this.dice[i] = forcedDice ? forcedDice[i] : Math.floor(this.rng() * 6) + 1;
      }
    }
    this.rollsLeft -= 1;
    this.hasRolledThisTurn = true;
    return true;
  }

  toggleHold(idx) {
    if (!this.hasRolledThisTurn || this.rollsLeft === 0 || idx < 0 || idx >= 5) return false;
    this.held[idx] = !this.held[idx];
    return true;
  }

  scoreTurn(catId) {
    if (this.over || !this.hasRolledThisTurn) return false;
    const sheet = this.scores[this.turn];
    if (sheet[catId] !== undefined) return false;

    // Yahtzee Bonus (+100) if already scored 50 in yahtzee and rolled another 5-of-a-kind
    if (sheet.yahtzee === 50 && scoreCategory('yahtzee', this.dice) === 50) {
      this.yahtzeeBonuses[this.turn] += 100;
    }

    sheet[catId] = scoreCategory(catId, this.dice);
    this.held = [false, false, false, false, false];
    this.rollsLeft = 3;
    this.hasRolledThisTurn = false;

    if (this.scores.every((s) => Object.keys(s).length === CATEGORIES.length)) {
      this.over = true;
    } else if (this.vsAI) {
      this.turn = 1 - this.turn;
    }
    return true;
  }

  getTotals(player = 0) {
    const s = this.scores[player];
    const upper = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes']
      .reduce((acc, id) => acc + (s[id] || 0), 0);
    const upperBonus = upper >= 63 ? 35 : 0;
    const lower = ['threeKind', 'fourKind', 'fullHouse', 'smStraight', 'lgStraight', 'yahtzee', 'chance']
      .reduce((acc, id) => acc + (s[id] || 0), 0);
    const yBonus = this.yahtzeeBonuses[player] || 0;
    return { upper, upperBonus, lower, yBonus, total: upper + upperBonus + lower + yBonus };
  }
}

export function chooseYahtzeeCategory(game, player = 1) {
  const s = game.scores[player];
  const open = CATEGORIES.filter((c) => s[c.id] === undefined);
  open.sort((a, b) => scoreCategory(b.id, game.dice) - scoreCategory(a.id, game.dice));
  return open[0]?.id || null;
}

export function chooseYahtzeeHolds(dice) {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dice) counts[d]++;
  let bestVal = 6;
  let bestCount = 0;
  for (let v = 1; v <= 6; v++) {
    if (counts[v] > bestCount || (counts[v] === bestCount && v > bestVal)) {
      bestCount = counts[v];
      bestVal = v;
    }
  }
  return dice.map((d) => d === bestVal && bestCount >= 2);
}
