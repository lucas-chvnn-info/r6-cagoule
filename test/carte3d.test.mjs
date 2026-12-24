import test from 'node:test';
import assert from 'node:assert/strict';
import { trousDe, trappesDe } from '../ui/carte3d.js';

// Plan de 20 × 20 m, une case tous les 10 cm, un mur cassable horizontal à y = 0
const l = 200, h = 200, plan = { zone: [-10, -10, 20, 20], l, h }, cassables = new Uint8Array(l * h);
for (let j = 99; j <= 101; j++) for (let i = 40; i < 160; i++) cassables[j * l + i] = 1;
const niveaux = [{ z: 0, cassables }], charge = (x, y, t = 10, nom = 'Charge exothermique') => ({ nom, t, fin: [x * 10, y * 10, 12] });

test('une charge sur un mur cassable ouvre un trou, dans le sens du mur, après son délai', () => {
  const [t, ...reste] = trousDe([charge(2, 0.3)], niveaux, plan);
  assert.equal(reste.length, 0);
  assert.equal(t.t, 15);
  assert.ok(Math.abs(t.x - 2) < 0.15 && Math.abs(t.y) < 0.15);
  assert.ok(Math.abs(t.dx) > 0.99 && Math.abs(t.dy) < 0.05);
});
test('loin du mur, sans place connue ou avec un autre gadget : rien ne s\'ouvre', () => {
  assert.equal(trousDe([charge(2, 3), charge(9, 0), { nom: 'Charge exothermique', t: 3, fin: [0, 0, 0] }, charge(2, 0.2, 5, 'Claymore')], niveaux, plan).length, 0);
});
test('deux charges au même endroit : un seul trou, le plus tôt', () => {
  const l2 = trousDe([charge(2, 0.2, 40), charge(2.2, -0.2, 20)], niveaux, plan);
  assert.equal(l2.length, 1);
  assert.equal(l2[0].t, 25);
});
test('pièce surélevée : le trou monte avec le sol', () => {
  const joueurs = [{ p: [0, 20, 5, 10, 0, 10, 22, 6, 10, 0] }];
  assert.ok(Math.abs(trousDe([charge(2, 0.2)], niveaux, plan, joueurs)[0].haut - 3.15) < 1e-6);
});

test('trappes : ouvertes par une chute ou une charge, jamais par un escalier', () => {
  const niveaux = [{ z: 0 }, { z: 4, trappes: [[10, 10, 1, 1], [20, 10, 1, 1]] }], j = (...p) => ({ p });
  // Chute de 4 m en 0,8 s au milieu de la première trappe
  const chute = { joueurs: [j(500, 95, 100, 40, 0, 504, 100, 100, 38, 0, 508, 101, 100, 0, 0)], gadgets: [] };
  assert.deepEqual(trappesDe(chute, niveaux).map((x) => [x.etage, x.place[0]]), [[1, 10]]);
  assert.ok(Math.abs(trappesDe(chute, niveaux)[0].t - 50) < 0.5);
  // Même descente à côté, ou en marchant dans un escalier
  assert.deepEqual(trappesDe({ joueurs: [j(500, 150, 100, 40, 0, 508, 150, 100, 0, 0)] }, niveaux), []);
  assert.deepEqual(trappesDe({ joueurs: [j(500, 70, 100, 40, 0, 508, 110, 100, 10, 0)] }, niveaux), []);
  // Charge de brèche posée dessus : ouverte après son délai ; un drone n'ouvre rien
  const g = (nom, x) => ({ joueurs: [], gadgets: [{ nom, t: 60, fin: [x, 100, 40] }] });
  assert.deepEqual(trappesDe(g('Charge de brèche lourde', 200), niveaux).map((x) => [x.t, x.place[0]]), [[65, 20]]);
  assert.deepEqual(trappesDe(g('Drone', 200), niveaux), []);
});
