// Export reports to a JSON file and import them back (to move them, or to share them).
//
// File: {"app": "bg_advisor_web", "kind": "reports", "version": 1, "exported": ISO time,
//        "reports": [report, ...]}. A bare report or a list of reports is read too.
//
// An imported file may come from anyone, so every report is checked and cleaned before it is
// stored: the report pages put some fields into HTML unescaped (numbers they expect), so no
// string may carry the characters that could open a tag or leave an attribute.

const KEY_RE = /^[A-Za-z0-9_]{1,200}$/;
const UNSAFE = { '<': '＜', '>': '＞', '"': '＂', '`': '｀' };

/** Copy of a JSON value with the unsafe characters of every string replaced. */
function clean(v, depth = 0) {
  if (depth > 40) throw new Error('too deep');
  if (typeof v === 'string') return v.replace(/[<>"`]/g, c => UNSAFE[c]);
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (v === null || typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.map(x => clean(x, depth + 1));
  if (typeof v === 'object') {
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      out[k] = clean(x, depth + 1);
    }
    return out;
  }
  return null;
}

/** A report that looks complete enough to be shown, or null. */
function validReport(r) {
  return r && typeof r === 'object' && !Array.isArray(r) && typeof r.key === 'string' && KEY_RE.test(r.key)
    && Array.isArray(r.rounds) && r.rounds.every(x => x && typeof x === 'object' && Number.isInteger(x.round))
    && (r.summary === undefined || (r.summary && typeof r.summary === 'object'));
}

/** A cleaned copy of one report from an untrusted source (the plugin's backup, say), or null if it is not a report. */
export function sanitizeReport(r) {
  if (!validReport(r)) return null;
  const c = clean(r);
  return validReport(c) ? c : null;
}

/** {reports: [cleaned reports], bad: number of entries that are not reports}. Throws on bad JSON. */
export function readExport(text) {
  const data = JSON.parse(text);
  const list = Array.isArray(data) ? data : data && Array.isArray(data.reports) ? data.reports : [data];
  const reports = [];
  let bad = 0;
  for (const r of list) {
    if (!validReport(r)) { bad += 1; continue; }
    const c = clean(r);
    if (validReport(c)) reports.push(c);
    else bad += 1;
  }
  return { reports, bad };
}

const reEscape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Finds any of these names as whole words (see replaceNames), with a #1234 that follows, so
 * "Ed#1234" never becomes "Player#1234". */
export const nameRegex = names =>
  new RegExp(`(?<![A-Za-z0-9_])(?:${names.map(reEscape).join('|')})(?:#[0-9]+)?(?![A-Za-z0-9_])`, 'g');

/**
 * Copy of a value with every string's occurrences of `names` replaced by `to`. A name counts
 * only when no ASCII letter, digit or _ touches it: "Ed vs Bob" and "Ed#1234" are replaced, but
 * a short name never eats into a Latin word ("Edwin", "Shred"). Chinese, Japanese or Korean text
 * has no spaces between words, so there a name is replaced wherever it appears ("對戰小明獲勝").
 * Trade-offs: a name that is a whole English word ("Wolf") is also replaced where that word
 * stands alone in other text (a minion's name), and a CJK name inside a longer CJK word too.
 */
function replaceNames(v, names, to) {
  if (!names.length) return v;
  const re = nameRegex(names);
  const walk = x => {
    if (typeof x === 'string') return x.replace(re, to);
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === 'object') {
      const out = {};
      for (const [k, y] of Object.entries(x)) out[k] = walk(y);
      return out;
    }
    return x;
  };
  return walk(v);
}

/**
 * Copy of a report with the player's BattleTag removed: the name (with and without its #1234),
 * and the same name inside the report key. Other players' names are not touched.
 */
export function anonymize(report) {
  const player = typeof report.player === 'string' ? report.player : '';
  if (!player) return report;
  const bare = player.split('#')[0];
  const keyForm = s => s.replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '');
  // Longest first, so "Name#1234" goes before "Name".
  const names = [...new Set([player, bare].filter(Boolean))].sort((a, b) => b.length - a.length);
  const out = replaceNames(report, names, 'Player');
  const pk = keyForm(player);
  if (pk && typeof report.key === 'string' && report.key.endsWith(pk)) out.key = report.key.slice(0, -pk.length) + 'player';
  out.player = 'Player';
  return out;
}

/**
 * Copy of a report with every player's name replaced and the log's path dropped, to attach to a
 * public issue. Throws if a name is still found somewhere else in it.
 */
export function anonymizeAll(report) {
  const out = structuredClone(report);
  const alias = new Map(report.player ? [[report.player, 'Player']] : []);
  let n = 0;
  const other = (name) => {
    if (!alias.has(name)) alias.set(name, `Opponent ${n += 1}`);
    return alias.get(name);
  };
  out.player = 'Player';
  for (const r of out.rounds) if (r.opponent && !r.ghost) r.opponent = other(r.opponent);
  for (const st of out.standings || []) for (const p of st.players) if (p.player) p.player = other(p.player);
  out.source = '';
  delete out.imported;
  const names = [...alias.keys()].flatMap(x => [x, x.split('#')[0]]).filter(Boolean);
  if (names.length) {
    const re = nameRegex(names);
    const found = x => (typeof x === 'string' ? x.search(re) >= 0 : !!x && typeof x === 'object' && Object.values(x).some(found));
    if (found(out)) throw new Error('a player\'s name is still in the report');
  }
  return out;
}

/** Let the browser save this file. */
export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Let the browser save these reports as a JSON file. */
export function downloadReports(reports, name) {
  const data = { app: 'bg_advisor_web', kind: 'reports', version: 1, exported: new Date().toISOString(), reports };
  downloadBlob(new Blob([JSON.stringify(data)], { type: 'application/json' }), name);
}

/** File-name-safe date: 2026-11-02. */
export function today() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
