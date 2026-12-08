// Card lookup: a CardID ("BG28_300") or a name (English, Simplified or Traditional Chinese).
// The catalogue comes from the engine itself; Traditional Chinese names from data/names_zhTW.json.

let byId = null;
let byName = null;
let tw = {};
let skins = {};

export function initCards(catalog, namesZhTW, heroSkins) {
  tw = namesZhTW || {};
  skins = heroSkins || {};
  byId = new Map();
  byName = new Map();
  for (const c of catalog) {
    byId.set(c.id, c);
    for (const key of [c.name, c.name_zh, tw[c.id]]) {
      if (!key) continue;
      const k = key.toLowerCase();
      if (!byName.has(k)) byName.set(k, []);
      byName.get(k).push(c);
    }
  }
}

export function card(id) {
  return byId.get(id);
}

export function allCards() {
  return byId.values();
}

let byDbf = null;

/** The CardID of a card's database id (a tag value such as TAG_SCRIPT_DATA_NUM_6). */
export function idOfDbf(dbf) {
  if (!byDbf || byDbf.from !== byId) {
    byDbf = new Map([...byId.values()].filter(c => c.dbf).map(c => [c.dbf, c.id]));
    byDbf.from = byId;
  }
  return byDbf.get(dbf) || null;
}

/** The card if it is a Magnetic minion (an enchantment's CardID without its "e"). */
export function magnetOf(id) {
  const c = byId.get(id);
  return c && c.kind === 'minion' && c.magnetic ? id : null;
}

export function hasCard(id) {
  return byId.has(id);
}

function rank(c) {
  // Prefer cards that can appear in a lobby, normal over golden copies, real Battlegrounds
  // ids over tutorial/test variants.
  const id = c.id;
  return [!c.reachable, !!c.normal_id, id.includes('Tutorial'),
          !(id.startsWith('BG') || id.startsWith('TB_Bacon')), id];
}

function cmpTuple(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

/** The card record for a CardID or a name; throws if unknown. */
export function resolve(cardRef, kind = null) {
  if (byId.has(cardRef)) return byId.get(cardRef);
  let hits = byName.get(String(cardRef).toLowerCase()) || [];
  if (kind) hits = hits.filter(c => c.kind === kind);
  if (!hits.length) throw new Error(`unknown card: ${cardRef}`);
  return [...hits].sort((a, b) => cmpTuple(rank(a), rank(b)))[0];
}

/** Traditional Chinese name, else English, else the id. */
export function nameOf(id) {
  if (tw[id]) return tw[id];
  const c = byId.get(id);
  return c ? c.name : id;
}

/**
 * The card the simulator knows for a cosmetic variant: hero skins map to their base hero
 * (data/hero_skins.json), other skinned cards (e.g. Hero Power tokens "..._SKIN_A_G") lose the
 * _SKIN_ part when that names a known card.
 */
export function baseId(id) {
  if (!id) return id;
  if (skins[id]) return skins[id];
  if (id.includes('_SKIN_')) {
    const stripped = id.replace(/_SKIN_[A-Za-z0-9]+/g, '');
    if (byId.has(stripped)) return stripped;
  }
  return id;
}
