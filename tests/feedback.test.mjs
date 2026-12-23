import test from 'node:test';
import assert from 'node:assert/strict';
import { ISSUES_URL, issueUrl } from '../web/js/feedback.js';
import { renderGame } from '../web/js/report.js';

const report = { key: '20261205_120100_1', format: 2, player: 'Ed#1234', date: '2026-12-05 12:01', source: 'Logs/x/Power.log',
  build: 258741, precision: 'full', hero: 'BG20_HERO_282', place: 3, standings: [],
  rounds: [{ round: 12, opponent: 'Wolf', result: 'opp', damage: 14, opp_hero: 'BG20_HERO_100', my_board: [], opp_board: [], decisions: [] }] };
const parts = url => {
  const u = new URL(url);
  return { base: u.origin + u.pathname, title: u.searchParams.get('title') || '', body: u.searchParams.get('body') || '' };
};

test('the issue names the game version, hero and round, and no player, log path or game id', () => {
  const { base, title, body } = parts(issueUrl(report, 12));
  assert.equal(base, `${ISSUES_URL}/new`);
  for (const x of ['258741', 'BG20_HERO_282', '12', 'full']) assert.ok(body.includes(x), x);
  assert.ok(title.includes('12'));
  for (const x of ['Ed', '1234', 'Wolf', 'Power.log', '20261205']) assert.ok(!(title + body).includes(x), x);
});

test('without a round or a report the issue still opens', () => {
  assert.ok(parts(issueUrl(report)).body.includes('258741'));
  assert.equal(parts(issueUrl()).base, `${ISSUES_URL}/new`);
});

test('text from an imported report cannot change the address', () => {
  const u = new URL(issueUrl({ ...report, hero: 'x&title=evil#y', build: '1&body=z' }, 3));
  assert.equal(u.origin + u.pathname, `${ISSUES_URL}/new`);
  assert.equal(u.searchParams.getAll('title').length, 1);
  assert.equal(u.searchParams.getAll('body').length, 1);
  assert.equal(u.hash, '');
});

test('a report links to it from every round and from the end, the sample too', () => {
  for (const sample of [false, true]) {
    const html = renderGame(report, { sample });
    assert.equal(html.split(`${ISSUES_URL}/new`).length - 1, 2);
    assert.ok(!/issues\/new[^"]*(Ed|Wolf)/.test(html));
  }
});
