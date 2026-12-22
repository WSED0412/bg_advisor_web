// Make web/data/sample_report.json, the sample report of the page (#/sample), from one exported
// or test-harness report of a real game:
//
//     node tools/make_sample.mjs report.json
//
// Every player's name is replaced (the export's own "hide my name" keeps the opponents'), and the
// log's path, the id and the time of day are dropped.

import { readFileSync, writeFileSync } from 'node:fs';
import { readExport } from '../web/js/share.js';

export function makeSample(report) {
  const out = structuredClone(report);
  const names = new Map([[report.player, 'Player']]);
  const other = name => {
    if (!names.has(name)) names.set(name, `Opponent ${names.size}`);
    return names.get(name);
  };
  out.player = 'Player';
  for (const r of out.rounds) if (r.opponent && !r.ghost) r.opponent = other(r.opponent);
  for (const st of out.standings || []) for (const p of st.players) if (p.player) p.player = other(p.player);
  out.key = 'sample';
  out.source = '';
  out.date = String(out.date || '').slice(0, 10);
  delete out.imported;
  const text = JSON.stringify(out);
  for (const name of names.keys()) {
    const bare = String(name || '').split('#')[0];
    if (bare && text.includes(JSON.stringify(bare).slice(1, -1))) throw new Error(`a player's name is still in the report: ${bare}`);
  }
  return out;
}

if (process.argv[1] && import.meta.url.endsWith('/tools/make_sample.mjs') && process.argv[2]) {
  const { reports } = readExport(readFileSync(process.argv[2], 'utf8'));
  if (reports.length !== 1) throw new Error(`expected one report, got ${reports.length}`);
  writeFileSync(new URL('../web/data/sample_report.json', import.meta.url), JSON.stringify(makeSample(reports[0])));
}
