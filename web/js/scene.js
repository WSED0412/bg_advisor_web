// Build a TavernGym game that holds a given scene (my warband vs one opponent).
//
// Seat 0 is me, seat 1 the opponent. Notes are {code, card} (rendered by the page). `atk`/`hp` are the numbers shown in the game, auras
// included; TavernGym adds board auras itself, so after setup the stored stats are corrected
// until TavernGym shows the same numbers (otherwise an aura would count twice).

import { card, nameOf, resolve } from './cards.js';
import { parseState, dumpState } from './simcore.js';

export const ME = 0, OPP = 1;
// A. F. Kay: a Hero Power with no combat effect, so the hero never changes a combat result.
const NEUTRAL_HERO = 'TB_BaconShop_HERO_16';
const KEYWORDS = new Set(['TAUNT', 'DIVINE_SHIELD', 'WINDFURY', 'REBORN', 'VENOMOUS', 'POISONOUS',
  'STEALTH', 'MAGNETIC', 'MEGA_WINDFURY', 'CLEAVE', 'IMMUNE', 'IMMUNE_ATTACKING']);

export class SceneError extends Error {
  // `code` 'unimplemented' / 'reworked' (with `card`): the simulator knows the card but not its
  // effect yet, or only its effect from before a rework.
  constructor(msg, code = null, cardId = null) {
    super(msg);
    this.code = code;
    this.card = cardId;
  }
}

// New patch content whose effect TavernGym does not run yet would play as a blank card, and a
// reworked card as its old self, quietly skewing the result: refuse the scene instead.
// Keyword-only cards count as implemented.
function notCurrent(id) {
  const c = card(id);
  if (c?.implemented === false) return 'unimplemented';
  if (c?.reworked) return 'reworked';
  return null;
}

// Cards whose effect only works in the recruit phase: on a board they fight as the plain minion.
const COMBAT_INERT = new Set(['BG37_Giant_910']);  // Timewarped Holmes

function requireImplemented(id, board = false) {
  if (board && COMBAT_INERT.has(id.replace(/_G$/, ''))) return;
  const why = notCurrent(id);
  if (why) throw new SceneError(`TavernGym has no current effect for ${id}`, why, id);
}

const A_PLAY = 46, N_POS = 8;

function recruitGame(engine, seed, lobby = null) {
  const cfg = { record_log: false };
  if (lobby && lobby.length) cfg.lobby_types = lobby.slice(0, 5);
  const g = engine.newGame(seed, cfg);
  const n = JSON.parse(g.stateJson()).players.length;
  for (let p = 0; p < n; p++) g.step(p, g.view(p).actions.CHOOSE);
  for (let p = 0; p < n; p++) {
    for (let i = 0; i < 4; i++) {  // choices some heroes open at the start (Finley, ...)
      const v = g.view(p);
      if (v.me.pending === null) break;
      g.step(p, v.actions.CHOOSE);
    }
  }
  return g;
}

function debug(g, cmd) {
  let out;
  try {
    out = g.debug(cmd);
  } catch (e) {
    throw new SceneError(`${cmd.cmd}: ${e.message}`);
  }
  if (out && typeof out === 'object' && !Array.isArray(out) && out.error) {
    throw new SceneError(`${cmd.cmd}: ${out.error}`);
  }
  return out;
}

function cardId(cardRef, kind = null) {
  try {
    return resolve(cardRef, kind).id;
  } catch {
    throw new SceneError(`TavernGym does not know card ${cardRef}`);
  }
}

function setupPlayer(g, p, side, notes, neutralHeroes = false) {
  const hero = side.hero;
  let heroSet = false;
  if (hero) {
    try {
      const h = resolve(hero, 'hero');
      if (h.hero_power_id && notCurrent(h.hero_power_id)) {
        notes.push({ code: 'unimplemented_hero', card: hero });
      } else {
        debug(g, { cmd: 'set_hero', p, hero: h.id });
        heroSet = true;
      }
    } catch {
      notes.push({ code: 'unknown_hero', card: hero });
    }
  }
  if (!heroSet) debug(g, { cmd: 'set_hero', p, hero: NEUTRAL_HERO });
  const power = side.hero_power;
  if (heroSet && power) {
    const have = (g.view(p).me.hero_power || {}).id;
    if (have !== power) {
      try {
        debug(g, { cmd: 'set_hero_power', p, slot: 0, card: power });
      } catch (e) {
        if (!(e instanceof SceneError)) throw e;
        notes.push({ code: 'unknown_hero_power', card: power });
      }
    }
  }

  const fields = {};
  for (const k of ['tier', 'health', 'armor']) if (k in side) fields[k] = Math.trunc(side[k]);
  if (Object.keys(fields).length) debug(g, { cmd: 'set_player', p, ...fields });

  if (side.deity) {
    try {
      const d = resolve(side.deity.card);
      debug(g, { cmd: 'set_deity', p, card: d.id, golden: !!d.normal_id,
                 atk: Math.trunc(side.deity.atk ?? d.atk), hp: Math.trunc(side.deity.hp ?? d.hp) });
    } catch {
      notes.push({ code: 'unknown_deity', card: side.deity.card });
    }
  }

  for (const t of side.trinkets || []) {
    try {
      debug(g, { cmd: 'give_trinket', p, card: cardId(t) });
    } catch (e) {
      if (!(e instanceof SceneError)) throw e;
      notes.push({ code: 'unknown_trinket', card: t });
    }
  }
  for (const r of side.rewards || []) {
    try {
      debug(g, { cmd: 'give_reward', p, card: r });
    } catch (e) {
      if (!(e instanceof SceneError)) throw e;
      notes.push({ code: 'unknown_reward', card: r });
    }
  }
  // Getting a trinket can trigger its "when you get this" effect again (Portable Factory
  // Discovers a minion): settle any choice it opens, then clear what it produced, so the
  // scene holds only the warband and hand from the log.
  settleChoices(g, p);
  for (const zone of ['board', 'hand']) debug(g, { cmd: 'clear_zone', p, zone });

  const board = side.board || [];
  if (board.length > 7) throw new SceneError('a warband holds at most 7 minions');
  board.forEach((m, i) => {
    const cid = cardId(m.card, 'minion');
    requireImplemented(cid, true);
    debug(g, { cmd: 'add_minion', p, zone: 'board', card: cid, golden: !!m.golden,
               atk: m.atk ?? null, hp: m.hp ?? null });
    if ('keywords' in m) {
      const bad = m.keywords.filter(k => !KEYWORDS.has(k));
      if (bad.length) throw new SceneError(`unknown keywords ${bad}`);
      debug(g, { cmd: 'edit_minion', p, zone: 'board', index: i, keywords: m.keywords });
    }
    const edit = extra => debug(g, { cmd: 'edit_minion', p, zone: 'board', index: i, ...extra });
    if ('counter' in m) edit({ counter: Math.trunc(m.counter) });
    // Magnetized minions and Dark Gifts: their effects (the stats are calibrated below).
    for (const a of m.attached || []) {
      let aid;
      try { aid = cardId(a); } catch { notes.push({ code: 'unknown_attached', card: a }); continue; }
      requireImplemented(aid);
      try { edit({ attach: aid }); } catch (e) {
        if (!(e instanceof SceneError)) throw e;
        notes.push({ code: 'unknown_attached', card: a });
      }
    }
    for (const a of m.gifts || []) {
      try {
        const aid = cardId(a);
        requireImplemented(aid);
        edit({ attach: aid });
      } catch (e) {
        if (!(e instanceof SceneError)) throw e;
        notes.push({ code: 'unknown_gift', card: a });
      }
    }
    if (m.gained?.length) {
      try { edit({ gained: m.gained.map(x => cardId(x)) }); } catch (e) {
        if (!(e instanceof SceneError)) throw e;
        notes.push({ code: 'unknown_gained', card: m.card });
      }
    }
  });

  // Minions a Hero Power took to fire in this combat (Lock and Load).
  for (const m of side.loaded || []) {
    const lost = { code: 'unknown_loaded', card: m.card };
    let cid;
    try { cid = cardId(m.card, 'minion'); } catch { notes.push(lost); continue; }
    requireImplemented(cid);
    const power = side.loaded_power || side.hero_power || '';
    const owe = { cmd: 'owe_minion', p, power, card: cid, golden: !!m.golden, atk: m.atk ?? null, hp: m.hp ?? null };
    try {
      debug(g, owe);
    } catch (e) {
      if (!(e instanceof SceneError)) throw e;
      try {
        if (!side.loaded_power || neutralHeroes) throw e;
        debug(g, { cmd: 'set_hero_power', p, slot: 1, card: power });
        debug(g, owe);
      } catch (e2) {
        if (!(e2 instanceof SceneError)) throw e2;
        notes.push(lost);
      }
    }
  }

  // A Hero Power used this turn that acts at the Start of Combat; it can be a second one.
  let armed = neutralHeroes ? null : side.power_armed;
  if (armed) {
    if (typeof armed !== 'string') armed = side.hero_power || (g.view(p).me.hero_power || {}).id || '';
    try {
      debug(g, { cmd: 'arm_power', p, power: armed });
    } catch (e) {
      if (!(e instanceof SceneError)) throw e;
      try {
        debug(g, { cmd: 'set_hero_power', p, slot: 1, card: armed });
        debug(g, { cmd: 'arm_power', p, power: armed });
      } catch (e2) {
        if (!(e2 instanceof SceneError)) throw e2;
        notes.push({ code: 'unknown_armed', card: armed });
      }
    }
  }

  castWaiting(g, p, side.spells || [], notes);

  for (const h of side.held || []) {
    let c = null;
    try { c = h.card ? resolve(h.card) : null; } catch { c = null; }
    if (!c || notCurrent(c.id)) { notes.push({ code: 'held_missing', card: h.card || '' }); continue; }
    try {
      if (c.kind === 'minion') {
        debug(g, { cmd: 'add_minion', p, zone: 'hand', card: c.id, golden: !!h.golden,
                   atk: h.atk ?? null, hp: h.hp ?? null });
      } else {
        debug(g, { cmd: 'add_spell', p, zone: 'hand', card: c.id });
      }
    } catch (e) {
      if (!(e instanceof SceneError)) throw e;
      notes.push({ code: 'held_failed', card: h.card });
    }
  }

  for (const h of side.hand || []) {
    let c = null;
    try { c = h.card ? resolve(h.card) : null; } catch { c = null; }
    if (!c) throw new SceneError(`TavernGym does not know card ${h.card}`);
    requireImplemented(c.id);
    if (c.kind === 'minion') {
      debug(g, { cmd: 'add_minion', p, zone: 'hand', card: c.id, golden: !!h.golden,
                 atk: h.atk ?? null, hp: h.hp ?? null });
    } else {
      debug(g, { cmd: 'add_spell', p, zone: 'hand', card: c.id });
    }
  }
}

/**
 * Cast again the spells that wait for this combat ("Start of Combat: ..."), so TavernGym holds
 * them too. What else casting does (buffs, cards) is undone: the board is calibrated to the
 * log's numbers afterwards and the hand is cleared.
 */
function castWaiting(g, p, spells, notes) {
  if (!spells.length) return;
  debug(g, { cmd: 'set_player', p, gold: 99 });
  for (const cid of spells) {
    if (cid.startsWith('TB_Bacon_Secrets_')) {
      try {
        debug(g, { cmd: 'add_secret', p, card: cid });
      } catch (e) {
        if (!(e instanceof SceneError)) throw e;
        notes.push({ code: 'unknown_secret', card: cid });
      }
      continue;
    }
    try {
      debug(g, { cmd: 'add_spell', p, zone: 'hand', card: cid });
    } catch (e) {
      if (!(e instanceof SceneError)) throw e;
      notes.push({ code: 'unknown_spell', card: cid });
      continue;
    }
    const hand = g.view(p).me.hand.length - 1;
    const action = A_PLAY + hand * N_POS;
    if (g.legalMask(p)[action] === '1') {
      g.step(p, action);
      settleChoices(g, p);
    } else {
      notes.push({ code: 'cannot_cast', card: cid });
    }
  }
  debug(g, { cmd: 'clear_zone', p, zone: 'hand' });
}

/** The players' "this game" numbers from the scene (not settable by a debug command). */
function setStats(engine, g, scene) {
  const sides = [[ME, scene.me.stats || {}], [OPP, scene.opponent.stats || {}]];
  const alive = Math.trunc(scene.alive || 0);
  if (!sides.some(([, st]) => Object.keys(st).length) && !alive && !scene.ghost) return g;
  // The logged "Tavern spells give an extra" numbers are totals that include the board's
  // bonuses, which TavernGym adds itself: only the rest is stored.
  const auras = new Map();
  for (const [p, st] of sides) {
    if ('spell_atk' in st || 'spell_hp' in st) auras.set(p, debug(g, { cmd: 'spell_extra', p }));
  }
  const state = parseState(g.stateJson());
  state.turn_alive = alive;  // the hero damage cap is off once four or fewer are left
  if (scene.ghost) state.ghost_player = OPP;  // beating a ghost deals no damage
  for (let [p, st] of sides) {
    const stats = state.players[p].stats;
    if (auras.has(p)) {
      const extra = auras.get(p);
      st = { ...st };
      for (const [k, total] of [['spell_atk', extra.atk], ['spell_hp', extra.hp]]) {
        const fromBoard = total - Number(stats[k] || 0);
        if (k in st) st[k] = Math.max(0, st[k] - fromBoard);
      }
    }
    for (const k of Object.keys(st).sort()) if (k in stats) stats[k] = Math.trunc(st[k]);
  }
  const g2 = engine.fromJson(dumpState(state));
  g.free();
  return g2;
}

/** Resolve pending choices of seat p (first option, else cancel). */
function settleChoices(g, p, limit = 8) {
  for (let i = 0; i < limit; i++) {
    const v = g.view(p);
    if (v.me.pending === null) return;
    const mask = g.legalMask(p);
    const a = [v.actions.CHOOSE, v.actions.CANCEL].find(x => mask[x] === '1');
    if (a === undefined) return;
    g.step(p, a);
  }
}

function calibrate(g, p, board, rounds = 3) {
  for (let r = 0; r < rounds; r++) {
    const shown = g.view(p).me.board;
    const stored = JSON.parse(g.stateJson()).players[p].board;
    let changed = false;
    const n = Math.min(board.length, shown.length, stored.length);
    for (let i = 0; i < n; i++) {
      const want = board[i], s = shown[i], st = stored[i];
      const da = (want.atk ?? s.atk) - s.atk;
      const dh = (want.hp ?? s.hp) - s.hp;
      if (da || dh) {
        debug(g, { cmd: 'edit_minion', p, zone: 'board', index: i,
                   atk: Math.max(0, st.atk + da), hp: Math.max(1, st.hp + dh) });
        changed = true;
      }
    }
    if (!changed) return;
  }
}

/** The scene in a TavernGym game; `notes` collects what could not be reproduced. */
export function build(engine, scene, notes = [], seed = 1) {
  let g = recruitGame(engine, seed, scene.lobby);
  try {
    if ('turn' in scene) debug(g, { cmd: 'set_turn', turn: Math.trunc(scene.turn) });
    setupPlayer(g, ME, scene.me, notes);
    setupPlayer(g, OPP, scene.opponent, notes);
    g = setStats(engine, g, scene);
    // The scene's numbers already hold the "this game" bonuses: record them as applied.
    for (const p of [ME, OPP]) debug(g, { cmd: 'adopt_bonuses', p });
    debug(g, { cmd: 'set_player', p: ME, gold: 99 });  // recruit decisions should never lack Gold
    calibrate(g, ME, scene.me.board || []);
    calibrate(g, OPP, scene.opponent.board || []);
  } catch (e) {
    g.free();
    throw e;
  }
  return g;
}

export const boardNames = (g, p = ME) => g.view(p).me.board.map(m => nameOf(m.id));
