// Golden test: the same fixtures are checked by the Python implementation (bg_advisor repo).
// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pct } from '../web/js/report.js';
import { describeGrade, grade, rankKey, isHopeless } from '../web/js/scoring.js';

const cases = JSON.parse(readFileSync(new URL('./fixtures/scoring.json', import.meta.url), 'utf8'));

test('grade and rankKey match the Python implementation', () => {
  for (const [i, c] of cases.entries()) {
    assert.equal(isHopeless([c.mine, c.best]), c.hopeless, `case ${i} hopeless`);
    const g = grade(c.mine, c.best, c.hopeless);
    assert.equal(g.score, c.grade.score, `case ${i} score`);
    assert.equal(g.verdict, c.grade.verdict, `case ${i} verdict`);
    assert.equal(g.mode, c.grade.mode, `case ${i} mode`);
    assert.ok(Math.abs(g.gap - c.grade.gap) < 1e-9, `case ${i} gap`);
    assert.deepEqual(rankKey(c.mine, c.hopeless), c.rank_mine, `case ${i} rankKey`);
  }
});

test('numbers are shown like in the Python report: an exact half goes to the even digit', () => {
  // f"{x:.0%}" for each of these
  assert.deepEqual([0.125, 0.375, 0.425, 0.625, 0.4251, 1].map(pct), ['12%', '38%', '42%', '62%', '43%', '100%']);
  // f"{gap:.1f}"
  const gap = x => describeGrade({ score: 99, verdict: '', gap: x, mode: 'win' }).match(/少 (\S+)/)[1];
  assert.deepEqual([0.25, 0.75, 1.25, 0.35, 0.26, 2].map(gap), ['0.2', '0.8', '1.2', '0.3', '0.3', '2.0']);
});
