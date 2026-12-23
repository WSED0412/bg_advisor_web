// One game cut out of a Power.log, safe to attach to a public issue.
//
// Nothing is searched and replaced: only the lines the reader uses are written (powerlog.js), and
// in them every place that can hold a player's name gets an alias, known name or not. The same
// name always gets the same alias, so the game still reads the same. Card names are dropped too
// (the card ids stay), so no free text is left; account numbers become 1 (me) or 0.

import { iterGames } from './powerlog.js';
import { keyOf } from './gamekey.js';
import { nameRegex } from './share.js';

const KEEP = new Set(['GameEntity', 'Bartender Bob']);
const timeOf = key => key.slice(key.indexOf('_') + 1);
const isBattlegrounds = g => g.lines.some(([, kind, body]) => kind === 'Game' && body.trim() === 'GameType=GT_BATTLEGROUNDS');

/** The lines of the game with this id, and of the reconnects that continue it; [] if not there. */
function linesOf(key, files) {
  const out = [];
  for (const g of iterGames(files)) {
    if (!isBattlegrounds(g)) { if (out.length) break; continue; }
    if (out.length ? !g.reconnect : timeOf(keyOf('', g.lines[0][0])) !== timeOf(key)) {
      if (out.length) break;
      continue;
    }
    for (const l of g.lines) out.push(l);  // too many for push(...lines)
  }
  return out;
}

/**
 * The game's log ([{text, source}] in time order) without names and account numbers, or null when
 * the game is not in these files. Throws if a name or account number is still found in it.
 */
export function shareableLog(key, files) {
  const lines = linesOf(key, files);
  if (!lines.length) return null;
  const alias = new Map();
  const accounts = new Set();
  // An entity is a number, "[... id=12 ...]", GameEntity, or else a player's name.
  const ref = (s) => {
    const x = s.trim();
    if (!x || /^\d+$/.test(x) || x.startsWith('[') || KEEP.has(x)) return s;
    if (!alias.has(x)) alias.set(x, `Player${alias.size + 1}`);
    return alias.get(x);
  };
  const out = lines.map(([time, kind, raw]) => {
    const body = raw
      .replace(/entityName=.*? (?=id=\d)/g, 'entityName=? ')
      .replace(/GameAccountId=\[hi=(\d+) lo=(\d+)\]/, (_, hi, lo) => {
        for (const n of [hi, lo]) if (n.length >= 6) accounts.add(n);
        return `GameAccountId=[hi=${/^0+$/.test(hi) ? 0 : 1} lo=0]`;
      })
      .replace(/(PlayerName=)(.*)$/, (_, a, n) => a + ref(n))
      .replace(/^(\s*id=\d+ Player=)(.*?)(?= (?:TaskList|EntitiesCount)=)/, (_, a, n) => a + ref(n))
      .replace(/^(\s*(?:TAG_CHANGE|HIDE_ENTITY - ) ?Entity=)(.*)(?= tag=\S+ value=)/, (_, a, n) => a + ref(n))
      .replace(/^(\s*BLOCK_START BlockType=\S+ Entity=)(.*?)(?= EffectCardId=)/, (_, a, n) => a + ref(n))
      .replace(/( Target=)(.*?)(?= SubOption)/, (_, a, n) => a + ref(n))
      .replace(/^(\s*\w+ - Updating (?:Entity=)?)(.*?)(?= CardID=)/, (_, a, n) => a + ref(n))
      .replace(/^(\s*(?:Source|Entities\[\d+\])=)(.*)$/, (_, a, n) => a + ref(n));
    return `D ${time} GameState.DebugPrint${kind}() - ${body}`;
  });
  const text = `${out.join('\n')}\n`;
  const names = [...alias.keys()].flatMap(n => [n, n.split('#')[0]]).filter(Boolean);
  if (names.length && nameRegex(names).test(text)) throw new Error('a player\'s name is still in the log');
  for (const n of accounts) if (text.includes(n)) throw new Error('an account number is still in the log');
  return text;
}
