import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN_GAMES, trends } from '../web/js/trends.js';

const o = win => ({ win, tie: 0, loss: 1 - win });
const lost = (round, damage, mine, best, my_tier = 6) => ({
  round, result: 'opp', damage, my_tier, opp_tier: 6,
  ...(mine === null ? {} : { sim_outcome: o(mine) }),
  ...(best === null ? {} : { positioning: { score: 80, best_outcome: o(best) } }),
});
let day = 0;
const game = (rounds, extra = {}) => {
  day += 1;
  return { key: `k${day}`, player: 'Me#1', date: `2026-12-${String(day).padStart(2, '0')} 10:00`, complete: true, rounds,
           summary: { positioning_avg: 80, positioning_n: 10 },
           luck: { combat: { wins: 6, expected_wins: 7 } }, ...extra };
};
const five = rounds => Array.from({ length: 5 }, () => game(rounds));
const share = tr => Object.fromEntries(tr.causes.map(c => [c.cause, c.damage]));

test('no trends before the player has enough games', () => {
  assert.equal(MIN_GAMES, 5);
  assert.equal(trends(five([]).slice(1)), null);
  assert.equal(trends([]), null);
});

test('each lost combat counts for exactly one cause', () => {
  const tr = trends(five([
    lost(3, 1, 0, 0, 2),        // weak, on pace, early
    lost(7, 2, 0, 0, 4),        // weak, on pace, mid
    lost(12, 4, 0, 0, 6),       // weak, on pace, late
    lost(13, 8, 0, 0, 5),       // weak and behind the pace
    lost(14, 16, 0.2, 0.9, 4),  // positioning, even though behind the pace
    lost(10, 32, 0.8, 0.8),     // unlucky
    lost(11, 64, 0.4, 0.4),     // close
    lost(15, 128, null, null),  // not simulated
    { round: 1, result: 'me', damage: 9, my_tier: 1 },
  ]));
  assert.deepEqual(share(tr), { weak_early: 5, weak_mid: 10, weak_late: 20, tempo: 40, positioning: 80,
                                unlucky: 160, close: 320, unknown: 640 });
  assert.equal(tr.damage, 1275);
  assert.equal(tr.causes.at(-1).cause, 'unknown', 'not simulated is listed last');
  assert.equal(tr.top, 'close', 'and is never the headline');
});

test('round boundaries of early, mid and late', () => {
  const tr = trends(five([lost(5, 1, 0, 0), lost(6, 2, 0, 0), lost(9, 4, 0, 0), lost(10, 8, 0, 0)]));
  assert.deepEqual(share(tr), { weak_early: 5, weak_mid: 30, weak_late: 40 });
});

test('only the latest 20 games, whatever order they come in', () => {
  const old = Array.from({ length: 5 }, () => game([lost(12, 100, 0, 0)]));
  const recent = Array.from({ length: 20 }, () => game([lost(3, 1, 0, 0, 2)]));
  const tr = trends([...old, ...recent]);
  assert.equal(tr.games, 20);
  assert.deepEqual(share(tr), { weak_early: 20 });
});

test("other people's and unfinished games are left out; my own imported ones count", () => {
  const mine = five([]);
  assert.equal(trends([...mine, game([], { imported: 'x', player: 'Bob#2' }), game([], { complete: false })]).games, 5);
  assert.equal(trends([...mine, game([], { imported: 'x' })]).games, 6);
});

test('positioning: the latest 10 games against the 10 before, weighted by scored rounds', () => {
  const s = (avg, n) => ({ summary: { positioning_avg: avg, positioning_n: n } });
  const before = Array.from({ length: 10 }, () => game([], s(70, 10)));
  const latest = [...Array.from({ length: 9 }, () => game([], s(null, 0))), game([], s(90, 10))];
  assert.deepEqual(trends([...before, ...latest]).positioning, { now: 90, before: 70, nowGames: 10, beforeGames: 10 });
  assert.equal(trends([...before.slice(6), ...latest]).positioning.before, null, 'too few earlier games to compare');
});

test('luck adds up over the games that have it', () => {
  const tr = trends([...five([]), game([], { luck: undefined })]);
  assert.deepEqual(tr.luck, { expected: 35, wins: 30 });
  assert.equal(trends(five([]).map(g => ({ ...g, luck: null }))).luck, null);
});

test('no damage taken, and old reports without a summary, do not break it', () => {
  const tr = trends(five([]).map(({ summary, luck, ...g }) => g));
  assert.equal(tr.damage, 0);
  assert.equal(tr.top, null);
  assert.equal(tr.positioning, null);
});
