import test from 'node:test';
import assert from 'node:assert/strict';
import { boiseries, portesDe } from '../ui/portes.js';

// 20 × 20 m, cases de 10 cm, mur de 20 cm à la rangée 100, percé d'une porte de 1 m
const l = 200, h = 200, mur = (trous) => { const m = new Uint8Array(l * h); for (let j = 100; j < 102; j++) for (let i = 0; i < l; i++) if (!trous.some(([a, b]) => i >= a && i < b)) m[j * l + i] = 1; return m; };

test('une porte dans un mur, dans les deux sens', () => {
  assert.deepEqual(portesDe(mur([[60, 70]]), l, h, 0.1), [{ x0: 60, x1: 70, y0: 100, y1: 102, couche: true }]);
  const tourne = new Uint8Array(l * h), m = mur([[60, 70]]);
  for (let j = 0; j < h; j++) for (let i = 0; i < l; i++) tourne[i * l + j] = m[j * l + i];
  assert.deepEqual(portesDe(tourne, l, h, 0.1), [{ x0: 100, x1: 102, y0: 60, y1: 70, couche: false }]);
});
test('ni grande ouverture, ni couloir, ni poteau', () => {
  assert.equal(portesDe(mur([[60, 100]]), l, h, 0.1).length, 0);
  const couloir = new Uint8Array(l * h);
  for (let j = 50; j < 150; j++) for (const i of [80, 81, 92, 93]) couloir[j * l + i] = 1;
  assert.equal(portesDe(couloir, l, h, 0.1).length, 0);
  const poteaux = new Uint8Array(l * h);
  for (const i0 of [80, 92]) for (let j = 100; j < 102; j++) for (let i = i0; i < i0 + 2; i++) poteaux[j * l + i] = 1;
  assert.equal(portesDe(poteaux, l, h, 0.1).length, 0);
});
test('linteau au-dessus de la porte, plus haut si le sol monte, absent sans place', () => {
  const p = portesDe(mur([[60, 70]]), l, h, 0.1), bas = (d) => Math.min(...d.filter((_, i) => i % 4 === 2));
  assert.ok(Math.abs(bas(boiseries(p, 3, 0.1).linteaux) * 3 - 2.12) < 1e-3);
  assert.ok(Math.abs(bas(boiseries(p, 4, 0.1, [1]).linteaux) * 4 - 3.12) < 1e-3);
  assert.equal(boiseries(p, 3, 0.1, [1]).linteaux.length, 0);
});
