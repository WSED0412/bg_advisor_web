// Reconnects and logs that stop early. The same cases (fixtures/reconnect.json) are checked by the
// Python version (bg_advisor repo, tests/test_reconnect.py). Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { initCards } from '../web/js/cards.js';
import { readGames } from '../web/js/bglog.js';
import { renderGame } from '../web/js/report.js';

const fixture = name => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const DATA = JSON.parse(fixture('reconnect.json').toString('utf8'));
initCards(JSON.parse(gunzipSync(fixture('catalog.json.gz')).toString('utf8')), {}, {});

const partText = p => [...DATA.dump, ...p.lines].map((l) => {
  const line = l.replace('{turn}', p.turn).replace('{damage}', p.damage);
  return `D ${p.time} GameState.DebugPrint${line.startsWith('#') ? 'Game' : 'Power'}() - ${line.replace(/^#/, '')}\n`;
}).join('');

for (const c of DATA.cases) {
  test(c.name, () => {
    const files = new Map();
    for (const p of c.parts) files.set(p.file, (files.get(p.file) || '') + partText(p));
    const got = readGames([...files].map(([source, text]) => ({ source, text }))).map(g => ({
      files: g.source.split(' + '), start: g.start, complete: g.complete,
      combats: g.combats.map(x => [x.round, x.winner, x.damage]), standings: g.standings.map(s => s.round),
    }));
    assert.deepEqual(got, c.want);
  });
}

test('an unknown result is shown as such', () => {
  const r = { round: 2, result: '', damage: 0, decisions: [], my_board: [], opp_board: [], opp_hero: 'x' };
  const html = renderGame({ format: 2, key: 'k', hero: 'x', date: '', player: '', rounds: [r] });
  assert.ok(html.includes('<span class="pill s-none">不明</span>'));
});
