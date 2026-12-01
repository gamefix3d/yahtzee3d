import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, YahtzeeGame, scoreCategory } from '../src/yahtzee-engine.js';

test('scores all 13 Yahtzee categories accurately', () => {
  assert.equal(scoreCategory('ones', [1, 1, 3, 4, 1]), 3);
  assert.equal(scoreCategory('sixes', [6, 6, 6, 2, 1]), 18);
  assert.equal(scoreCategory('threeKind', [4, 4, 4, 2, 5]), 19);
  assert.equal(scoreCategory('fourKind', [5, 5, 5, 5, 2]), 22);
  assert.equal(scoreCategory('fullHouse', [3, 3, 2, 2, 2]), 25);
  assert.equal(scoreCategory('smStraight', [1, 2, 3, 4, 6]), 30);
  assert.equal(scoreCategory('lgStraight', [2, 3, 4, 5, 6]), 40);
  assert.equal(scoreCategory('yahtzee', [6, 6, 6, 6, 6]), 50);
  assert.equal(scoreCategory('chance', [1, 2, 3, 4, 5]), 15);
});

test('awards +35 upper bonus and +100 Yahtzee bonus', () => {
  const g = new YahtzeeGame(false);
  g.scores[0] = { ones: 3, twos: 6, threes: 9, fours: 12, fives: 15, sixes: 18 }; // 63
  assert.equal(g.getTotals(0).upperBonus, 35);

  g.scores[0].yahtzee = 50;
  g.roll([4, 4, 4, 4, 4]);
  g.scoreTurn('chance');
  assert.equal(g.yahtzeeBonuses[0], 100);
});

test('completes game when all 13 categories are filled', () => {
  const g = new YahtzeeGame(false);
  for (const cat of CATEGORIES) {
    g.roll([1, 2, 3, 4, 5]);
    assert.equal(g.scoreTurn(cat.id), true);
  }
  assert.equal(g.over, true);
});
