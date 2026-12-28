// Discover luck and Magnetic minions, the same cases as the Python version (bg_advisor repo,
// tests/test_luck.py). Discover luck needs the wasm build: skipped without it.
// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { initCards } from '../web/js/cards.js';
import { isMagnetic } from '../web/js/decisions.js';
import { Engine } from '../web/js/engine.js';
import { discoverLuck } from '../web/js/luck.js';

initCards(JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/catalog.json.gz', import.meta.url))).toString('utf8')), {}, {});
const wasm = new URL('../web/engine/taverngym.wasm', import.meta.url);
const skip = existsSync(wasm) ? false : 'no wasm build';

test('Magnetic is the keyword, wherever the text says so', () => {
  assert.ok(isMagnetic('BG26_147'));     // "Magnetic At the end of your turn..."
  assert.ok(isMagnetic('BG25_807t'));    // "Windfury Can Magnetize to Mechs and Demons"
  assert.ok(!isMagnetic('BG_CFM_315'));
});

const WEAVER = 'BGS_004', CAT = 'BG_CFM_315', BOT = 'BG26_146', GUNNER = 'BG31_149';
const minion = (card, atk, hp, entity) => ({
  card, atk, hp, keywords: [], entity, origin: 0, attached: [], counter: null, gained: [], gifts: [],
});

async function luckOf(offered) {
  const side = board => ({ name: '', hero: 'TB_BaconShop_HERO_16', heroPower: '', health: 30, armor: 0, tier: 1,
                           trinkets: [], board, spells: [], rewards: [], stats: {}, deity: null, loaded: [],
                           powerArmed: '', held: [], loadedPower: '' });
  const pick = { round: 1, kind: 'discover', source: '', chosen: 10, tier: 1,
                 options: offered.map((c, i) => minion(c, 1, 1, 10 + i)) };
  const me = side([minion(WEAVER, 1, 4, 1), minion(WEAVER, 1, 4, 2), minion(offered[0], 1, 1, 10)]);
  me.held = [{ card: GUNNER }];  // the engine looks for triples when a card comes to the hand
  const combat = { round: 1, me, opp: side([minion(offered[0], 1, 1, 20)]), lobby: [], alive: 0, winner: '', damage: 0 };
  const sizes = new Map();
  const sim = {  // keeps the size of each warband; a later card in the pool wins more
    async runStates(states) {
      const out = new Map();
      for (const [id, s] of states) {
        out.set(id, { n: 1, win: out.size / 1000, tie: 0, loss: 1 - out.size / 1000, dmg_dealt: 0, dmg_taken: 0 });
        sizes.set(id, JSON.parse(s).players[0].board.length);
      }
      return out;
    },
  };
  const engine = await Engine.create(await WebAssembly.compile(readFileSync(wasm)));
  return { sizes, luck: await discoverLuck(engine, sim, pick, [combat], ['BEAST', 'DEMON', 'MECHANICAL', 'MURLOC']) };
}

test('a minion that would make a triple is left out of the Discover pool', { skip }, async () => {
  const { sizes, luck } = await luckOf([CAT, BOT, GUNNER]);
  assert.deepEqual([...new Set(sizes.values())], [3]);
  assert.ok(!sizes.has(WEAVER));
  assert.equal(luck.pool_size, sizes.size);
});

test('no Discover luck when an offered minion would make a triple', { skip }, async () => {
  assert.equal((await luckOf([CAT, WEAVER, GUNNER])).luck, null);
});
