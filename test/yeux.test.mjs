import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ciblesDe, regardAt, regardLu, tirsRecents, tangage, viser } from '../ui/yeux.js';
import { etatJoueur } from '../ui/vue3d.js';
import { degager } from '../ui/carte3d.js';
import { operateur, armeEnMain, couche } from '../ui/corps3d.js';

// Trajet : dixièmes, x, y, z (décimètres), regard (degrés)
const vue = {
  joueurs: [{ pseudo: 'A', p: [0, 0, 0, 0, 350, 100, 0, 0, 0, 10] }, { pseudo: 'B', p: [0, 100, 0, 30, 180, 100, 100, 0, 30, 180] }],
  coups: [{ t: 5, tireur: 'A', victime: 'B' }], morts: [{ t: 5, tueur: 'A', victime: 'B', headshot: true }],
};

test('le regard passe par 0° sans faire le tour', () => {
  const p = [0, 0, 0, 0, 350, 10, 0, 0, 0, 10];
  assert.ok(Math.abs(regardAt(p, 5, etatJoueur)) < 0.02);
});

test('la visée monte vers la victime au moment du tir, puis revient', () => {
  const c = ciblesDe(vue, 'A', etatJoueur);
  assert.equal(c.length, 1);
  const a = tangage(c, 5);
  assert.ok(a > 0.27 && a < 0.3, a);
  assert.equal(tangage(c, 3), 0);
  assert.ok(tangage(c, 5.4) < a);
  assert.ok(Math.abs(viser(c, 5, 0.1)) < 1e-6);
  assert.equal(viser(c, 5, 1.5), 1.5); // trop loin : ce n'est pas lui qu'il regardait
});

test('l\'œil ne reste pas dans un mur', () => {
  const l = 40, m = new Uint8Array(l * l);
  for (let y = 0; y < l; y++) m[y * l + 20] = 1;
  const [x] = degager(m, l, l, 22, 20, 4);
  assert.ok(x > 24.3 && x < 24.8, x);
  assert.deepEqual(degager(m, l, l, 30, 20, 4), [30, 20]);
});

test('personnages : triangles entiers, à taille humaine', () => {
  const o = operateur(), z = [];
  for (let i = 2; i < o.length; i += 6) z.push(o[i]);
  assert.equal(o.length % 18, 0);
  assert.ok(Math.max(...z) > 1.78 && Math.max(...z) < 1.9 && Math.min(...z) > -0.01);
  assert.equal(couche(o).length, o.length);
  assert.equal(armeEnMain().length % 18, 0);
  assert.ok([...o].every(Number.isFinite));
});

test('regard lu dans le replay : passage par 0°, visée progressive, joueur immobile', () => {
  const r = [0, 3550, 0, 0, 20, 50, -100, 4, 170, 950, -100, 4];
  const m = regardLu(r, 0.1);
  assert.ok(Math.abs(Math.sin(m.a)) < 0.01 && Math.cos(m.a) > 0.99 && Math.abs(m.p + 0.0873) < 0.001 && m.vise === 0.5);
  // Immobile puis tourné : il regarde encore au même endroit à mi-chemin
  assert.ok(Math.abs(regardLu(r, 1).a - 0.0873) < 0.001);
  assert.ok(Math.abs(regardLu(r, 5).a - 1.658) < 0.001);
  // Penché à gauche (8), puis à droite (16) : passe par le milieu, sans toucher à la posture
  const q = regardLu([0, 0, 0, 9, 20, 0, 0, 21], 0.1);
  assert.ok(q.penche === 0 && q.accroupi === 1 && q.vise === 0.5);
  assert.equal(regardLu([0, 0, 0, 16, 20, 0, 0, 16], 0.1).penche, 1);
  assert.equal(regardLu([], 1), null);
  assert.equal(regardLu(undefined, 1), null);
});

test('tirs récents : seulement ceux qui viennent de partir', () => {
  const f = [100, 0, 110, 0, 118, 1, 400, 0];
  assert.deepEqual(tirsRecents(f, 1.2, 0.13).map((x) => +x.toFixed(2)), [0.02, 0.1]);
  assert.deepEqual(tirsRecents(f, 0.9, 0.13), []);
  assert.deepEqual(tirsRecents(undefined, 1, 0.13), []);
});
