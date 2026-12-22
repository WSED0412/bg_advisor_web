import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { makeSample } from '../tools/make_sample.mjs';

const report = () => ({
  key: '20261205_120100_1', player: 'Ed#1234', date: '2026-12-05 12:01', source: 'Logs/x/Power.log', imported: 'x',
  rounds: [{ round: 1, opponent: 'Wolf' }, { round: 2, opponent: 'ghost text', ghost: true }, { round: 3, opponent: '小明' }],
  standings: [{ round: 1, players: [{ player: 'Ed#1234', me: true }, { player: '小明' }, { player: '' }, { player: 'Other' }] }],
});

test('the sample has no player names, log path, id or time of day', () => {
  const s = makeSample(report());
  assert.deepEqual(s.rounds.map(r => r.opponent), ['Opponent 1', 'ghost text', 'Opponent 2']);
  assert.deepEqual(s.standings[0].players.map(p => p.player), ['Player', 'Opponent 2', '', 'Opponent 3']);
  assert.deepEqual([s.player, s.key, s.source, s.date, s.imported], ['Player', 'sample', '', '2026-12-05', undefined]);
});

test('a name left anywhere else stops the sample from being made', () => {
  const r = report();
  r.rounds[0].notes = ['小明 was here'];
  assert.throws(() => makeSample(r), /still in the report/);
});

test('the published sample report is anonymous and complete', () => {
  const f = new URL('../web/data/sample_report.json', import.meta.url);
  assert.ok(existsSync(f));
  const s = JSON.parse(readFileSync(f, 'utf8'));
  assert.equal(s.format, 2);
  assert.equal(s.precision, 'full');
  assert.equal(s.complete, true);
  assert.equal(s.source, '');
  const names = [s.player, ...s.rounds.filter(r => r.opponent && !r.ghost).map(r => r.opponent),
                 ...s.standings.flatMap(x => x.players.map(p => p.player)).filter(Boolean)];
  for (const n of names) assert.match(n, /^(Player|Opponent \d)$/);
});
