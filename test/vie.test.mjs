import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vieA } from '../ui/vie.js';

test('PV au fil de la manche, mise à terre et relève', () => {
  const s = [0, 110, 0, 5000, 62, 0, 5100, 0, 1, 5600, 20, 0];
  assert.deepEqual(vieA(s, 10), { pv: 110, max: 110, terre: false, touche: 0 });
  assert.deepEqual(vieA(s, 50.25), { pv: 62, max: 110, terre: false, touche: 0.5 });
  assert.equal(vieA(s, 52).terre, true);
  assert.deepEqual(vieA(s, 56.1), { pv: 20, max: 110, terre: false, touche: 0 }); // relevé : pas une blessure
  assert.equal(vieA(undefined, 3), null);
  assert.equal(vieA([], 3), null);
});
