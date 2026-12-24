import test from 'node:test';
import assert from 'node:assert/strict';
import { armeA, ballesA } from '../ui/arme.js';
import { armeEnMain, pistoletEnMain } from '../ui/corps3d.js';

const j = { a: [100, 0, 500, 2, 900, 3, 1200, 4], b: [100, 0, 31, 150, 0, 100, 1, 17, 90, 0, 600, 0, 30, 150, 0, 700, 0, 1, 150, 1, 900, 0, 31, 120, 0] };

test('arme en main : principale, pistolet, puis gadget, avec le geste entre les deux', () => {
  assert.equal(armeA({}, 3), null);
  assert.equal(armeA(j, 0.5), null);
  assert.deepEqual([armeA(j, 3).main, armeA(j, 3).range], [0, 1]);
  assert.deepEqual([armeA(j, 5).range, armeA(j, 8).range, armeA(j, 8).dessin], [1, 0, 2]);
  assert.deepEqual([armeA(j, 10).dessin, armeA(j, 12).dessin, armeA(j, 12).range, armeA(j, 13).range], [3, 3, 0, 1]);
});

test('balles de chaque arme et rechargement', () => {
  assert.deepEqual(ballesA(j, 0, 2), { chargeur: 31, reserve: 150, recharge: 0 });
  assert.deepEqual(ballesA(j, 1, 8), { chargeur: 17, reserve: 90, recharge: 0 });
  assert.equal(ballesA(j, 0, 8).recharge, 0.5);
  assert.deepEqual(ballesA(j, 0, 9.5), { chargeur: 31, reserve: 120, recharge: 0 });
  assert.equal(ballesA({}, 0, 3), null);
});

test('formes des armes : triangles complets, nombres valides', () => {
  for (const f of [armeEnMain(), pistoletEnMain()]) assert.ok(f.length % 18 === 0 && f.every(Number.isFinite));
});
