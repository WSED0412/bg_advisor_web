// Magnetic minions.
// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { initCards } from '../web/js/cards.js';
import { isMagnetic } from '../web/js/decisions.js';

initCards(JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/catalog.json.gz', import.meta.url))).toString('utf8')), {}, {});

test('Magnetic is the keyword, wherever the text says so', () => {
  assert.ok(isMagnetic('BG26_147'));     // "Magnetic At the end of your turn..."
  assert.ok(isMagnetic('BG25_807t'));    // "Windfury Can Magnetize to Mechs and Demons"
  assert.ok(!isMagnetic('BG_CFM_315'));
});
