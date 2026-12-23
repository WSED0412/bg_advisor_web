// Make web/data/sample_report.json, the sample report of the page (#/sample), from one exported
// or test-harness report of a real game:
//
//     node tools/make_sample.mjs report.json
//
// Every player's name is replaced (the export's own "hide my name" keeps the opponents'), and the
// log's path, the id and the time of day are dropped.

import { readFileSync, writeFileSync } from 'node:fs';
import { anonymizeAll, readExport } from '../web/js/share.js';

export function makeSample(report) {
  const out = anonymizeAll(report);
  return { ...out, key: 'sample', date: String(out.date || '').slice(0, 10) };
}

if (process.argv[1] && import.meta.url.endsWith('/tools/make_sample.mjs') && process.argv[2]) {
  const { reports } = readExport(readFileSync(process.argv[2], 'utf8'));
  if (reports.length !== 1) throw new Error(`expected one report, got ${reports.length}`);
  writeFileSync(new URL('../web/data/sample_report.json', import.meta.url), JSON.stringify(makeSample(reports[0])));
}
