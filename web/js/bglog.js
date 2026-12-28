// Battlegrounds facts from a Power.log: each combat's warbands, the recruit decisions,
// placement and whether the game ended.
//
// - two Player entities: the local player and a dummy (BACON_DUMMY_PLAYER) that is Bartender
//   Bob during recruit and each combat opponent during combat (it is renamed each time);
// - GameEntity TURN is odd in the recruit phase and even in combat;
// - in combat, STEP=MAIN_START comes after both warbands are in place and before any
//   Start of Combat effect, so that is where a combat is captured.

import { PowerLog, iterGames } from './powerlog.js';
import { card as cardOf, baseId, idOfDbf, magnetOf, resolve } from './cards.js';

const KW_TAGS = ['TAUNT', 'DIVINE_SHIELD', 'REBORN', 'POISONOUS', 'VENOMOUS', 'STEALTH', 'CLEAVE', 'IMMUNE'];
const PLAYABLE = new Set(['MINION', 'BATTLEGROUND_SPELL', 'SPELL']);
const BOB = 'TB_BaconShopBob';
const BREAKERS = ['TB_BaconShop_DragBuy', 'TB_BaconShop_DragSell', 'TB_BaconShop_8p_Reroll',
  'TB_BaconShopTechUp', 'BG36_Button_DarkGift', 'TB_BaconShopLockAll'];

export function minionOf(e) {
  const kws = KW_TAGS.filter(t => e.get(t));
  const wf = e.get('WINDFURY');
  if (wf >= 3 || e.get('MEGA_WINDFURY')) kws.push('MEGA_WINDFURY');
  else if (wf) kws.push('WINDFURY');
  const cid = baseId(e.cardId);
  const m = { card: cid, atk: e.get('ATK'), hp: e.get('HEALTH') - e.get('DAMAGE'), keywords: kws, entity: e.id };
  const base = stripG(cid);
  const [tag, conv] = COUNTER_TAGS[base] || [];
  if (tag && tag in e.tags) {
    let counter = e.get(tag);
    if (conv) counter = conv(counter);
    // Hammer Hero: NUM_1 is the +Attack it gives (starts at 1, golden 2); the counter is the
    // improvements so far.
    if (base === 'BG37_019') counter = Math.max(0, counter - (cid.endsWith('_G') ? 2 : 1));
    m.counter = counter;
  }
  return m;
}

const stripG = id => (id && id.endsWith('_G') ? id.slice(0, -2) : id);

// Minions whose TavernGym counter the log keeps in a tag of their own: [tag, shown -> counter].
// The checks behind each rule are in bg_advisor/bg_advisor/bglog.py.
const NUM_1 = 'TAG_SCRIPT_DATA_NUM_1';
const left = goal => [NUM_1, v => Math.max(0, goal - v)];  // missions with "(N left!)"
const COUNTER_TAGS = {
  BG34_PreMadeChamp_004: ['TAG_SCRIPT_DATA_NUM_3'],  // Timewarped Jungle King
  BG32_822: ['TAG_SCRIPT_DATA_NUM_3'],               // Fire-forged Evoker
  BG35_602: [NUM_1, v => Math.floor(v / 3)],         // Lurking Leviathan
  BG36_763: left(30), BG37_037: left(8), BG37_516: left(15), BG37_863: left(15), BG37_886: left(8),
  BG37_008: left(5), BG37_042: left(15), BG37_180: left(5), BG37_324: left(40),
  BG37_019: [NUM_1],                                 // Hammer Hero (see minionOf)
  BG35_814: ['TAG_SCRIPT_DATA_NUM_2'],               // Scarlet Survivor
};

// A Dark Gift on a minion is an enchantment "<the gift's CardID>e<n>" with IS_NIGHTMARE_BONUS.
const GIFT_ENCH = /^(BG\d+_MidGameEffect_\w*?)e\d*$/;
function giftOf(e) {
  if (!e.get('IS_NIGHTMARE_BONUS')) return '';
  const found = GIFT_ENCH.exec(e.cardId || '');
  if (!found) return '';
  try {
    return resolve(found[1]).kind === 'dark_gift' ? found[1] : '';
  } catch {
    return '';
  }
}

// Cards whose own trigger blocks act in combat (not players, the game, or enchantments).
const CARD_TYPES = new Set(['MINION', 'SPELL', 'HERO_POWER', 'BATTLEGROUND_TRINKET', 'BATTLEGROUND_SPELL',
  'BATTLEGROUND_QUEST_REWARD']);
// Hero Powers that take a minion to fire it in the next combat (TAG_SCRIPT_DATA_ENT_1).
const LOADING_POWERS = new Set(['BG22_HERO_000p_Alt']);
// Enchantment -> the card whose Deathrattle the minion gained.
const GAINED_DR = { BG37_900e: 'BG37_900' };
// Hero Powers that, once used, act at the next Start of Combat.
const ARMED_POWERS = new Set(['TB_BaconShop_HP_103']);
// The player's Deity: a "Secret Deity [DNT]" in the Secret zone.
const SECRET_DEITY = 'BG_OldGod';
// An eliminated player's warband fights as a ghost with this hero.
const GHOST_HERO = 'TB_BaconShop_HERO_KelThuzad';

function deityOf(e) {
  const id = idOfDbf(e.get('TAG_SCRIPT_DATA_NUM_6') || e.get('BACON_EVOLUTION_CARD_ID'));
  if (!id) return null;
  const atk = e.get('TAG_SCRIPT_DATA_NUM_2') || e.get('BACON_EVOLUTION_CARD_OVERWRITE_ATK');
  const hp = e.get('TAG_SCRIPT_DATA_NUM_3') || e.get('BACON_EVOLUTION_CARD_OVERWRITE_HEALTH');
  return atk && hp ? { card: id, atk, hp } : { card: id };
}

export const minionScene = m => {
  const sc = { card: m.card, atk: m.atk, hp: Math.max(1, m.hp), keywords: m.keywords };
  if (m.attached?.length) sc.attached = m.attached;
  if (m.counter != null) sc.counter = m.counter;
  if (m.gained?.length) sc.gained = m.gained;
  if (m.gifts?.length) sc.gifts = m.gifts;
  return sc;
};

export const sideScene = s => {
  const sc = {
    hero: s.hero, hero_power: s.heroPower, health: Math.max(1, s.health), armor: s.armor, tier: Math.max(1, s.tier),
    trinkets: s.trinkets, spells: s.spells || [], stats: s.stats || {}, rewards: s.rewards || [],
    board: s.board.map(minionScene),
  };
  if (s.deity) sc.deity = s.deity;
  if (s.loaded?.length) {
    sc.loaded = s.loaded.map(minionScene);
    if (s.loadedPower && s.loadedPower !== s.heroPower) sc.loaded_power = s.loadedPower;
  }
  if (s.powerArmed) sc.power_armed = s.powerArmed;
  if (s.held?.length) sc.held = s.held;
  return sc;
};

export const combatScene = c => {
  const sc = { turn: c.round, me: sideScene(c.me), opponent: sideScene(c.opp) };
  if (c.lobby && c.lobby.length) sc.lobby = c.lobby;
  if (c.alive) sc.alive = c.alive;
  if (c.opp.hero === GHOST_HERO) sc.ghost = true;
  return sc;
};

// Player tags -> TavernGym player stats ("this game" numbers that change combats).
const STAT_TAGS = [
  ['1844', 'gem_atk'], ['BACON_BLOODGEMBUFFATKVALUE', 'gem_atk'],          // Blood Gems' extra Attack
  ['2827', 'gem_hp'], ['BACON_BLOODGEMBUFFHEALTHVALUE', 'gem_hp'],
  ['2878', 'elementals_played'], ['BACON_ELEMENTAL_PLAY_COUNTER', 'elementals_played'],
  ['NUM_SPELLS_PLAYED_THIS_GAME', 'spells_cast'],
  ['TAVERN_SPELL_ATTACK_INCREASE', 'spell_atk'], ['TAVERN_SPELL_HEALTH_INCREASE', 'spell_hp'],  // totals
  ['3874', 'beetle_atk'], ['3924', 'beetle_hp'],                            // Beetles' extra stats this game
  ['4468', 'volumizer_atk'], ['4469', 'volumizer_hp'],                      // Volumizers' extra stats this game
];
// "This game" numbers kept in an enchantment on the player (TAG_SCRIPT_DATA_NUM_1..n), not a tag.
const ENCHANT_STATS = {
  BG25_011pe: ['undead_atk'],  // Undead Bonus Attack Player Enchant: Deathswarmer +1, Plaguerunner +2...
  BG_TTN_401pe: ['automatons_summoned'],
  BG34_Giant_362pe: ['beast_atk', 'beast_hp'],  // Goldrinn's Blessing
};
const LOBBY_SIZE = 5;

/** The lobby's minion types, from the pool minions seen in the game (most cards first). */
export function lobbyTypes(log) {
  const count = new Map(), seen = new Set();
  for (const e of log.entities.values()) {
    if (e.cardtype !== 'MINION' || !e.get('IS_BACON_POOL_MINION')) continue;
    const cid = baseId(e.cardId);
    if (seen.has(cid)) continue;
    seen.add(cid);
    const races = (cardOf(cid) || {}).races || [];
    if (!races.length || races.length > 2) continue;  // neutral, or "all types"
    for (const r of races) count.set(r, (count.get(r) || 0) + 1);
  }
  const ranked = [...count].filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([r]) => r);
  return ranked.slice(0, LOBBY_SIZE).sort();
}

class Reader {
  constructor(log, game) {
    this.log = log;
    this.g = game;
    this.pending = null;  // [combat, my life, opp life]
    this.oppHero = 0;
    this.myName = [0, ''];       // [my player id, my name]
    this.seen = [];              // [player id, name] pairs met in combat
    this.lastLearned = ['', 0];  // [name, player id] last paired
    this.openPlay = null;
    // Enchantments whose tags changed while the open play ran (a Magnetic minion's copy attached
    // to a host that already carries one adds to that enchantment).
    this.touched = new Set();
    // Hero damage taken in this combat, added up from my hero's DAMAGE and ARMOR changes, so Armor
    // gained during the fight cannot hide a loss.
    this.myHero = 0;
    this.myHit = 0;
    this.seq = 0;
    this.run = 0;
    this.lastWasPlay = false;
    // Some clients (255790) place the opponent's hero and warband only after MAIN_START: until
    // the first attack, an incomplete snapshot is taken again after each top-level block.
    this.snapOpen = false;
    this.snapDepth = 0;  // blocks still open at MAIN_START
    // My board's entities before the last play: a minion gone by the next play ends the run.
    this.boardBefore = new Set();
    log.onTag((l, e, tag, old, nw) => this._tag(l, e, tag, old, nw));
    log.onBlock((l, b, start) => this._block(l, b, start));
    log.onChoice((l, c) => this._choice(l, c));
  }

  get turn() {
    const ge = this.log.gameEntity;
    return ge !== null ? this.log.entity(ge).get('TURN') : 0;
  }

  players() {
    const me = this.log.localPlayer;
    if (me === null) return null;
    const others = [...this.log.playerEntity.values()].filter(e => e !== me);
    if (others.length !== 1) return null;
    return [this.log.entity(me), this.log.entity(others[0])];
  }

  heroLife(player) {
    return this.life(player.get('HERO_ENTITY'));
  }

  life(hero) {
    const h = this.log.entity(hero);
    return h.get('HEALTH') - h.get('DAMAGE') + h.get('ARMOR');
  }

  /**
   * The leaderboard hero of the same player as this combat hero. The opponent's hero in combat
   * is a copy: once the combat ends it is removed and its damage reset, while the leaderboard
   * hero keeps each of the eight players' life.
   */
  boardHero(hero) {
    const pid = this.log.entity(hero).get('PLAYER_ID');
    if (!pid) return hero;
    let best = 0;
    for (const e of this.log.entities.values()) {
      if (e.cardtype === 'HERO' && e.get('PLAYER_ID') === pid && e.get('PLAYER_LEADERBOARD_PLACE')
          && (e.zone === 'SETASIDE' || e.zone === 'PLAY') && (!best || e.id < best)) best = e.id;
    }
    return best || hero;
  }

  /** Players still in the game: leaderboard heroes with life left (one per player). */
  alive() {
    const heroes = new Map();
    for (const e of this.log.entities.values()) {
      const pid = e.get('PLAYER_ID');
      if (e.cardtype === 'HERO' && pid && e.get('PLAYER_LEADERBOARD_PLACE')
          && (e.zone === 'SETASIDE' || e.zone === 'PLAY' || e.zone === 'GRAVEYARD')
          && (!heroes.has(pid) || e.id < heroes.get(pid))) heroes.set(pid, e.id);
    }
    return [...heroes.values()].filter(id => this.life(id) > 0).length;
  }

  /** What stays on a minion as an enchantment: Magnetized minions, Dark Gifts, gained Deathrattles. */
  attachMagnets(board) {
    const hosts = new Map(board.map(m => [m.entity, m]));
    const add = (m, key, v) => (m[key] ||= []).push(v);
    for (const e of this.log.entities.values()) {
      const m = hosts.get(e.get('ATTACHED'));
      if (!m || e.zone !== 'PLAY') continue;
      const gift = giftOf(e);
      if (gift) { add(m, 'gifts', gift); continue; }
      if (GAINED_DR[e.cardId]) { add(m, 'gained', GAINED_DR[e.cardId]); continue; }
      if (!e.cardId || !e.cardId.endsWith('e')) continue;
      const magnet = magnetOf(e.cardId.slice(0, -1));
      if (magnet) for (let k = magnetCopies(e, magnet); k > 0; k--) add(m, 'attached', magnet);
    }
  }

  side(player, name) {
    const ctl = player.controller;
    const hero = this.log.entity(player.get('HERO_ENTITY'));
    const inPlay = [...this.log.entities.values()].filter(e => e.controller === ctl && e.zone === 'PLAY');
    const power = inPlay.find(e => e.cardtype === 'HERO_POWER');
    const trinkets = inPlay.filter(e => e.cardtype === 'BATTLEGROUND_TRINKET'
      && !e.cardId.startsWith('BG30_Trinket_')).map(e => e.cardId);  // unpicked placeholders
    const board = this.log.inZone(ctl, 'PLAY', 'MINION').map(minionOf);
    this.attachMagnets(board);
    const tier = player.get('PLAYER_TECH_LEVEL') || hero.get('PLAYER_TECH_LEVEL');
    // Spells cast during recruit that act at the start of combat wait in the Secret zone.
    const secrets = this.log.inZone(ctl, 'SECRET');
    const spells = secrets
      .filter(e => e.cardId && (e.cardtype === 'BATTLEGROUND_SPELL' || e.cardtype === 'SPELL')
        && baseId(e.cardId) !== SECRET_DEITY).map(e => baseId(e.cardId));
    const secretDeity = secrets.find(e => baseId(e.cardId) === SECRET_DEITY);
    const deity = secretDeity ? deityOf(secretDeity) : null;
    const rewards = inPlay.filter(e => e.cardtype === 'BATTLEGROUND_QUEST_REWARD' && e.cardId).map(e => baseId(e.cardId));
    const stats = {};
    for (const [tag, k] of STAT_TAGS) {
      const v = player.get(tag);
      if (v) stats[k] = v;
    }
    for (const e of inPlay) {
      const keys = ENCHANT_STATS[e.cardId];
      if (keys && e.get('ATTACHED') === player.id) {
        keys.forEach((k, i) => {
          const v = e.get(`TAG_SCRIPT_DATA_NUM_${i + 1}`);
          if (v) stats[k] = v;
        });
      }
    }
    const loading = inPlay.filter(e => e.cardtype === 'HERO_POWER' && LOADING_POWERS.has(baseId(e.cardId))
      && e.get('TAG_SCRIPT_DATA_ENT_1'));
    const loaded = loading.map(e => minionOf(this.log.entity(e.get('TAG_SCRIPT_DATA_ENT_1'))));
    const loadedPower = loading.length ? baseId(loading[0].cardId) : '';
    const armed = inPlay.find(e => e.cardtype === 'HERO_POWER' && ARMED_POWERS.has(baseId(e.cardId))
      && e.get('BACON_HERO_POWER_ACTIVATED'));
    const powerArmed = armed ? baseId(armed.cardId) : '';
    // The hand matters to some combats (the opponent's is shown in combat too).
    const held = this.log.inZone(ctl, 'HAND').filter(e => e.cardId && PLAYABLE.has(e.cardtype)).map(e => {
      if (e.cardtype !== 'MINION') return { card: baseId(e.cardId) };
      const m = minionOf(e);
      return { card: m.card, atk: m.atk, hp: Math.max(1, m.hp) };
    });
    return { name, hero: baseId(hero.cardId), heroPower: power ? baseId(power.cardId) : '',
             health: hero.get('HEALTH') - hero.get('DAMAGE'), armor: hero.get('ARMOR'), tier, trinkets, board,
             spells, rewards, stats, deity, loaded, powerArmed, held, loadedPower };
  }

  myBoard() {
    const ps = this.players();
    if (!ps) return [];
    const board = this.log.inZone(ps[0].controller, 'PLAY', 'MINION').map(minionOf);
    this.attachMagnets(board);  // decision scenes start from this board
    return board;
  }

  myTier() {
    const ps = this.players();
    if (!ps) return 0;
    const me = ps[0];
    return me.get('PLAYER_TECH_LEVEL') || this.log.entity(me.get('HERO_ENTITY')).get('PLAYER_TECH_LEVEL');
  }

  _tag(log, e, tag, old, nw) {
    if (this.openPlay && e.cardtype === 'ENCHANTMENT') this.touched.add(e.id);
    if (tag === 'HERO_ENTITY' && log.refByName && /^\d+$/.test(nw) && e.id !== log.localPlayer) {
      this.learnName(log.lastName.get(e.id) || '', parseInt(nw, 10));
      return;
    }
    if (tag === 'COPIED_FROM_ENTITY_ID') {
      // Each round's copy of a minion links back to the previous one.
      if (/^\d+$/.test(nw)) {
        const from = parseInt(nw, 10);
        if (from && from !== e.id) {
          if (!this.g.copied.has(e.id)) this.g.copied.set(e.id, from);
          this.revealLoaded(e, from);
        }
      }
      return;
    }
    if (tag === 'PLAYER_LEADERBOARD_PLACE') {
      const ps = this.players();
      if (ps && e.id === ps[0].get('HERO_ENTITY') && /^\d+$/.test(nw)) this.g.place = parseInt(nw, 10);
      return;
    }
    if ((tag === 'DAMAGE' || tag === 'ARMOR') && e.id === this.myHero && this.pending) {
      const before = toInt(old), after = toInt(nw);
      const hit = tag === 'DAMAGE' ? after - before : before - after;
      if (hit > 0) this.myHit += hit;
      return;
    }
    if (e.id !== log.gameEntity) return;
    if (tag === 'STATE' && nw === 'COMPLETE') { this.g.complete = true; return; }
    if (tag === 'STEP' && nw === 'MAIN_START' && this.turn % 2 === 0 && this.turn > 0) {
      const ps = this.players();
      if (!ps) return;
      const [me, opp] = ps;
      // The dummy player carries the current opponent's name in combat.
      const combat = { round: Math.floor(this.turn / 2), me: this.side(me, this.g.player),
                       opp: this.side(opp, this.oppName(opp)), winner: '', damage: 0 };
      combat.alive = this.alive();
      this.g.combats.push(combat);
      this.oppHero = this.boardHero(opp.get('HERO_ENTITY'));
      this.pending = [combat, this.heroLife(me), this.life(this.oppHero)];
      this.myHero = me.get('HERO_ENTITY');
      this.myHit = 0;
      this.snapOpen = true;
      this.snapDepth = log.blocks.length;
    } else if (tag === 'TURN') {
      this.snapOpen = false;
      if (this.pending) this.finishCombat();
      this.lastWasPlay = false;
    }
  }

  /** Every player's life and place now, from the leaderboard heroes. */
  /** The dummy player, named after this combat's opponent, takes that opponent's hero. The log
   * may still use the previous opponent's name then: a name is trusted when it is new (it differs
   * from the last one paired), or when it comes back with the same player. A ghost
   * (Kel'Thuzad...) is not the player's own hero: no player id then. */
  learnName(name, hero) {
    const card = baseId(this.log.entity(hero).cardId);
    if (!name || !card || card === BOB) return;
    const board = this.log.entity(this.boardHero(hero));
    let pid = board.get('PLAYER_ID');
    if (!(pid && baseId(board.cardId) === card && board.get('PLAYER_LEADERBOARD_PLACE'))) pid = 0;
    const [lastName, lastPid] = this.lastLearned;
    if (name === lastName && pid !== lastPid) return;  // the previous opponent's name, not yet replaced
    this.lastLearned = [name, pid];
    if (pid && !this.seen.some(([p, n]) => p === pid && n === name)) this.seen.push([pid, name]);
  }

  /** A player's name, only when the log never paired it otherwise: one name for this player, and
   * that name for no one else (the dummy player's name is not reliable). */
  nameOf(pid) {
    if (pid === this.myName[0]) return this.myName[1];
    const mine = new Set(this.seen.filter(([p]) => p === pid).map(([, n]) => n));
    if (mine.size !== 1) return '';
    const [name] = mine;
    return this.seen.every(([p, n]) => n !== name || p === pid) ? name : '';
  }

  /** This combat's opponent's name, when known for sure; else the dummy player's latest name
   * (which may still be the previous opponent's). */
  oppName(opp) {
    const hero = opp.get('HERO_ENTITY');
    const board = this.log.entity(this.boardHero(hero));
    if (board.get('PLAYER_LEADERBOARD_PLACE') && baseId(board.cardId) === baseId(this.log.entity(hero).cardId)) {
      const name = this.nameOf(board.get('PLAYER_ID'));
      if (name) return name;
    }
    return this.log.lastName.get(opp.id) || '';
  }

  /** Every player's life and place now. Names are known only for me and the players I have fought. */
  standing(combat) {
    const rnd = combat.round;
    const me = this.log.localPlayer;
    const myPid = me != null ? this.log.entity(this.log.entity(me).get('HERO_ENTITY')).get('PLAYER_ID') : 0;
    if (myPid && combat.me.name) this.myName = [myPid, combat.me.name];
    const heroes = new Map();
    for (const e of this.log.entities.values()) {
      const pid = e.get('PLAYER_ID');
      if (e.cardtype === 'HERO' && pid && e.get('PLAYER_LEADERBOARD_PLACE')
          && (e.zone === 'SETASIDE' || e.zone === 'PLAY' || e.zone === 'GRAVEYARD')
          && (!heroes.has(pid) || e.id < heroes.get(pid).id)) heroes.set(pid, e);
    }
    if (heroes.size < 2) return;
    const players = [...heroes.keys()].sort((a, b) => a - b).map(pid => {
      const e = heroes.get(pid);
      return { pid, hero: baseId(e.cardId), life: this.life(e.id),
               place: e.get('PLAYER_LEADERBOARD_PLACE'), me: pid === myPid, player: this.nameOf(pid) };
    });
    this.g.standings = this.g.standings.filter(x => x.round !== rnd);
    this.g.standings.push({ round: rnd, players });
  }

  /** A loaded minion can be hidden when the combat begins: its card shows on the fired copy. */
  revealLoaded(copy, src) {
    if (!this.pending || !copy.cardId) return;
    for (const side of [this.pending[0].me, this.pending[0].opp]) {
      (side.loaded || []).forEach((m, i) => {
        if (m.entity === src && !m.card) side.loaded[i] = { ...minionOf(copy), entity: src };
      });
    }
  }

  finishCombat(ended = true) {
    const [combat, myLife, oppLife] = this.pending;
    this.pending = null;
    const ps = this.players();
    // The log stops in the middle of the fight: its result is not known.
    if (!ended && (!ps || Math.max(myLife - this.heroLife(ps[0]), this.myHit) <= 0)) return;
    this.standing(combat);
    if (!ps) return;
    const [me] = ps;
    // Life lost, or the damage events seen if Armor gained in the fight hides part of it.
    const lost = Math.max(myLife - this.heroLife(me), this.myHit);
    this.myHero = 0;
    this.myHit = 0;
    // The opponent's leaderboard hero, kept when the combat began (by now, the next turn, the
    // other player is Bob).
    const dealt = oppLife - this.life(this.oppHero || 0);
    if (lost > 0) { combat.winner = 'opp'; combat.damage = lost; }
    else if (me.get('BACON_WON_LAST_COMBAT')) { combat.winner = 'me'; combat.damage = Math.max(0, dealt); }
    else combat.winner = 'tie';
  }

  /** A minion bought from the Tavern: remember the whole Tavern at that moment. */
  buy(log, bob, target) {
    const shop = log.inZone(bob.controller, 'PLAY', 'MINION').map(minionOf);
    if (shop.some(m => m.entity === target) && shop.length >= 2) {
      this.g.picks.push({ round: Math.floor(this.turn / 2) + 1, kind: 'buy', source: '', chosen: target, options: shop,
                          tier: this.myTier() });
    }
  }

  /** A Discover of minions during recruit, and the one picked. */
  _choice(log, c) {
    if (c.type !== 'GENERAL' || this.turn % 2 === 0 || c.chosen.length !== 1 || c.options.length < 2) return;
    if (this.g.player && c.player !== this.g.player) return;
    if (c.source !== null) {  // a card taken from a Discover opened by a played card
      const e = log.entity(c.chosen[0]);
      const minion = e.cardtype === 'MINION';
      this.g.found.push({ round: Math.floor(this.turn / 2) + 1, source: c.source, card: baseId(e.cardId),
                          atk: minion ? e.get('ATK') : null, hp: minion ? e.get('HEALTH') - e.get('DAMAGE') : null });
    }
    const ents = c.options.map(id => log.entity(id));
    if (ents.some(e => e.cardtype !== 'MINION')) return;
    const source = c.source !== null ? baseId(log.entity(c.source).cardId) : '';
    this.g.picks.push({ round: Math.floor(this.turn / 2) + 1, kind: 'discover', source, chosen: c.chosen[0],
                        options: ents.map(minionOf), tier: this.myTier() });
  }

  /** Retake a combat snapshot that missed the opponent's hero or warband. */
  completeSnapshot() {
    let [combat, myLife, oppLife] = this.pending;
    if (combat.opp.hero !== BOB && combat.opp.board.length && combat.me.board.length) {
      this.snapOpen = false;
      return;
    }
    const ps = this.players();
    if (!ps) return;
    const [me, opp] = ps;
    if (this.log.entity(opp.get('HERO_ENTITY')).cardId === BOB) return;  // not placed yet
    const side = this.side(opp, this.oppName(opp) || combat.opp.name);
    if (side.board.length || !combat.opp.board.length) {
      combat.opp = side;
      this.oppHero = this.boardHero(opp.get('HERO_ENTITY'));
      oppLife = this.life(this.oppHero);
    }
    if (!combat.me.board.length) {
      combat.me = this.side(me, combat.me.name);
      myLife = this.heroLife(me);
    }
    this.pending = [combat, myLife, oppLife];
  }

  cardBlock(b) {
    if ((b.type !== 'TRIGGER' && b.type !== 'POWER') || b.entity === null) return false;
    return CARD_TYPES.has(this.log.entity(b.entity).cardtype);
  }

  _block(log, b, start) {
    if (this.turn % 2 === 0 && this.snapOpen && this.pending) {
      if (start && b.type === 'ATTACK') this.snapOpen = false;  // the fight has begun
      else if (start && log.blocks.length <= this.snapDepth + 1 && this.cardBlock(b)) {
        // A card's own trigger changes the boards: a retake after it would hold what it summoned.
        this.completeSnapshot();
        this.snapOpen = false;
      } else if (!start && log.blocks.length <= this.snapDepth) this.completeSnapshot();
      return;
    }
    if (this.turn % 2 === 0 || log.blocks.length > (start ? 1 : 0)) return;  // top-level recruit blocks
    if (b.type !== 'PLAY' || b.entity === null) return;
    const ps = this.players();
    if (!ps) return;
    const me = ps[0];
    const e = log.entity(b.entity);
    if (start) {
      this.openPlay = null;
      this.touched = new Set();
      if (e.controller !== me.controller) return;
      if (e.cardId === 'TB_BaconShop_DragBuy' && b.target !== null) this.buy(log, ps[1], b.target);
      if (BREAKERS.some(x => e.cardId.startsWith(x)) || (!PLAYABLE.has(e.cardtype) && e.cardtype !== 'HERO_POWER')) {
        this.lastWasPlay = false;
        return;
      }
      if (PLAYABLE.has(e.cardtype) && e.zone !== 'HAND') return;
      const board = this.myBoard();
      let target = null;
      if (b.target !== null) {
        const i = board.findIndex(m => m.entity === b.target);
        target = i >= 0 ? i : null;
      }
      const now = new Set(board.map(m => m.entity));
      const gone = [...this.boardBefore].some(x => !now.has(x));
      this.boardBefore = now;
      if (!this.lastWasPlay || e.cardtype === 'HERO_POWER' || gone) this.run += 1;
      this.seq += 1;
      this.openPlay = { round: Math.floor(this.turn / 2) + 1, seq: this.seq, card: baseId(e.cardId), kind: e.cardtype,
                        handStats: [e.get('ATK'), e.get('HEALTH') - e.get('DAMAGE')], boardBefore: board,
                        targetIndex: target, magnetizedTo: null, position: null, entity: e.id, run: this.run,
                        creator: e.get('CREATOR'), found: [] };
      this.lastWasPlay = e.cardtype !== 'HERO_POWER';
    } else {
      const p = this.openPlay;
      this.openPlay = null;
      if (!p || p.entity !== b.entity) return;
      if (p.kind === 'MINION') {
        let ench = null;
        for (const x of log.entities.values()) {
          if (x.cardtype === 'ENCHANTMENT' && x.get('MAGNETIC') && x.get('CREATOR') === p.entity) { ench = x; break; }
        }
        let tgt = ench ? ench.get('ATTACHED') : null;
        if (tgt === null && e.zone !== 'PLAY' && magnetOf(p.card)) {
          // No enchantment of its own: a copy of it was on the host already, and the game added
          // to that one (a 37.2 log: a second Accord-o-Tron on a Lullabot raised the first one's
          // "BG26_147e"; the played card went to SETASIDE).
          const hosts = new Set(p.boardBefore.map(m => m.entity));
          const mine = [...log.entities.values()].filter(x => x.cardId === p.card + 'e' && hosts.has(x.get('ATTACHED')));
          const touched = mine.filter(x => this.touched.has(x.id));
          const hit = touched.length ? touched : mine;
          if (hit.length && new Set(hit.map(x => x.get('ATTACHED'))).size === 1) tgt = hit[0].get('ATTACHED');
        }
        if (tgt !== null) {
          const i = p.boardBefore.findIndex(m => m.entity === tgt);
          p.magnetizedTo = i >= 0 ? i : null;
        }
        if (e.zone === 'PLAY' && e.controller === me.controller) p.position = e.get('ZONE_POSITION') - 1;
      }
      this.g.plays.push(p);
    }
  }
}

// Magnetic minions whose enchantment counts the copies on the host in TAG_SCRIPT_DATA_NUM_1: a
// second copy adds to the first one's enchantment (checked on 37.2 logs, game 3: six Accord-o-Trons
// and three Enchanted Sentinels on one Titus, the enchantments reached 6 and 3). Other cards use
// the tag for something else (values such as 18 or 90 on other Magnetic enchantments).
const STACKING_MAGNETS = new Set(['BG26_147', 'BG35_341']);

function magnetCopies(e, card) {
  if (!STACKING_MAGNETS.has(card)) return 1;
  const n = e.get('TAG_SCRIPT_DATA_NUM_1');
  return n >= 1 && n <= 7 ? n : 1;
}

const toInt = v => (/^-?\d+$/.test(v) ? parseInt(v, 10) : 0);

// ------------------------------------------------------------- card numbers vs the engine

const RE_CREATE = /^\s*FULL_ENTITY - Creating ID=\d+ CardID=(\S+)/;
const RE_TAGLINE = /^\s*tag=(\w+) value=(\S+)/;

/** Minions whose creation stats in this log never match the engine's card data. */
export function cardChanges(lines) {
  const seen = new Map();
  let cur = null, tags = {};
  const flush = () => {
    if (cur && tags.CARDTYPE === 'MINION') {
      const k = [parseInt(tags.ATK || 0, 10), parseInt(tags.HEALTH || 0, 10), parseInt(tags.TECH_LEVEL || 0, 10)].join(',');
      const id = baseId(cur);
      if (!seen.has(id)) seen.set(id, new Map());
      const m = seen.get(id);
      m.set(k, (m.get(k) || 0) + 1);
    }
  };
  for (const [, kind, body] of lines) {
    if (kind !== 'Power') continue;
    const m = RE_CREATE.exec(body);
    if (m) { flush(); cur = m[1]; tags = {}; continue; }
    if (cur !== null) {
      const t = RE_TAGLINE.exec(body);
      if (t) { tags[t[1]] = t[2]; continue; }
      flush();
      cur = null;
    }
  }
  flush();
  const out = [];
  for (const [cid, raw] of seen) {
    const c = cardOf(cid);
    if (!c || c.kind !== 'minion') continue;
    const engine = [c.atk, c.hp, c.tier];
    // A copy created without its tier (summoned in combat...) has the tier its other copies show;
    // with none or several shown, the engine's (so a tier-only change still shows).
    const shown = new Set([...raw.keys()].map(k => Number(k.split(',')[2])).filter(t => t));
    const fill = shown.size === 1 ? [...shown][0] : engine[2];
    const cnt = new Map();
    for (const [k, n] of raw) {
      const [a, h, t] = k.split(',').map(Number);
      const key = [a, h, t === 0 ? fill : t].join(',');
      cnt.set(key, (cnt.get(key) || 0) + n);
    }
    if (cnt.has(engine.join(',')) || cnt.size !== 1) continue;
    const [[k, n]] = [...cnt];
    let client = k.split(',').map(Number);
    if (client[2] === 0) {  // tier not shown on this entity
      if (client[0] === engine[0] && client[1] === engine[1]) continue;
      client = [client[0], client[1], engine[2]];
    }
    out.push({ card: cid, name: c.name, engine, client, seen: n });
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// ------------------------------------------------------------- games

/** The local player's name from the game header (the player with a real account). */
function localName(rg) {
  const names = new Map(), his = new Map();
  for (const [, kind, body] of rg.lines.slice(0, 4000)) {
    const b = body.trim();
    let m = kind === 'Game' ? /^PlayerID=(\d+), PlayerName=(.*)$/.exec(b) : null;
    if (m) names.set(parseInt(m[1], 10), m[2]);
    m = kind === 'Power' ? /^Player EntityID=\d+ PlayerID=(\d+) GameAccountId=\[hi=(\d+)/.exec(b) : null;
    if (m) his.set(parseInt(m[1], 10), parseInt(m[2], 10));
  }
  for (const [pid, hi] of his) if (hi && names.has(pid)) return names.get(pid);
  return '';
}

/** Every Battlegrounds game in the given logs ([{text, source}]), reconnects merged. */
export function readGames(files) {
  const out = [];
  for (const rg of iterGames(files)) {
    // Skip other game modes before the (slower) entity replay.
    if (!rg.lines.some(([, kind, body]) => kind === 'Game' && body.trim() === 'GameType=GT_BATTLEGROUNDS')) continue;
    const log = new PowerLog();
    const game = { source: rg.source, build: 0, player: localName(rg), combats: [], plays: [], picks: [],
                   found: [], copied: new Map(), reconnect: rg.reconnect, firstRound: Math.floor((rg.turn + 1) / 2),
                   start: '', complete: false, place: 0, hero: '', cardChanges: [], standings: [] };
    const reader = new Reader(log, game);
    rg.run(log);
    if (log.header.gameType !== 'GT_BATTLEGROUNDS') continue;
    if (reader.pending) reader.finishCombat(game.complete);  // the game (or its log) ended in this combat
    game.build = log.header.build;
    const me = log.localPlayer;
    let pid = null;
    for (const [p, e] of log.playerEntity) if (e === me) { pid = p; break; }
    game.player = log.header.playerNames.get(pid) || '';
    for (const c of game.combats) c.me.name = game.player;
    game.cardChanges = cardChanges(rg.lines);
    game.start = rg.lines.length ? rg.lines[0][0] : '';
    if (game.combats.length) game.hero = game.combats[game.combats.length - 1].me.hero;
    game.lobby = lobbyTypes(log);
    if (!game.place) {
      const ps = reader.players();
      if (ps) game.place = log.entity(ps[0].get('HERO_ENTITY')).get('PLAYER_LEADERBOARD_PLACE');
    }
    out.push(game);
  }
  const games = mergeReconnects(out);
  for (const g of games) {
    attachFound(g);
    attachOrigins(g);
    delete g.copied;  // only needed here
    for (const c of g.combats) c.lobby = g.lobby || [];
  }
  return games;
}

/** Give each play the cards taken from the Discovers it opened. */
function attachFound(game) {
  const plays = new Map(game.plays.map(p => [`${p.round}:${p.entity}`, p]));
  for (const f of game.found) {
    const p = plays.get(`${f.round}:${f.source}`);
    if (p) p.found.push({ card: f.card, atk: f.atk, hp: f.hp });
  }
}

/** Mark each minion with its first entity, so a minion can be followed across rounds. */
function attachOrigins(game) {
  const root = e => {
    const seen = new Set();
    while (game.copied.has(e) && !seen.has(e)) {
      seen.add(e);
      e = game.copied.get(e);
    }
    return e;
  };
  for (const c of game.combats) for (const m of c.me.board) m.origin = root(m.entity);
  for (const k of game.picks) for (const m of k.options) m.origin = root(m.entity);
}

/** Join a game with the reconnect that continues it (same player, later rounds). Either part can
 * lack combats: a connection lost twice in a turn, or lost in the last fight. */
export function mergeReconnects(games) {
  const merged = [];
  for (const g of games) {
    const prev = merged.length ? merged[merged.length - 1] : null;
    const last = prev && prev.combats.length ? prev.combats[prev.combats.length - 1].round : 0;
    if (g.reconnect && prev && prev.player === g.player && !prev.complete
        && (g.combats.length ? g.combats[0].round > last : g.firstRound >= last)) {
      prev.combats.push(...g.combats);
      const lastRun = Math.max(0, ...prev.plays.map(p => p.run));
      for (const p of g.plays) p.run += lastRun;
      prev.plays.push(...g.plays);
      prev.picks.push(...g.picks);
      prev.found.push(...g.found);
      for (const [k, v] of g.copied) if (!prev.copied.has(k)) prev.copied.set(k, v);
      prev.source += ' + ' + g.source;
      prev.complete = g.complete;
      prev.place = g.place || prev.place;
      prev.hero = g.hero || prev.hero;
      prev.standings.push(...g.standings);
      // A reconnect replays the whole state, so it usually saw more of the lobby's types.
      if ((g.lobby || []).length > (prev.lobby || []).length) prev.lobby = g.lobby;
      const known = new Set(prev.cardChanges.map(c => c.card));
      prev.cardChanges.push(...g.cardChanges.filter(c => !known.has(c.card)));
    } else {
      merged.push(g);
    }
  }
  return merged;
}
