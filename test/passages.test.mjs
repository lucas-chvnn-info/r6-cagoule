import test from 'node:test';
import assert from 'node:assert/strict';
import { traversees } from '../ui/passages.js';
import { trousDe } from '../ui/carte3d.js';
import { creerVision } from '../ui/vision.js';

// 20 × 20 m, une case tous les 10 cm, un mur plein à y = 0 de x = -6 à x = 6
const l = 200, h = 200, plan = { zone: [-10, -10, 20, 20], l, h }, mur = () => { const m = new Uint8Array(l * h); for (let j = 99; j <= 101; j++) for (let i = 40; i < 160; i++) m[j * l + i] = 1; return m; };
const vide = new Uint8Array(l * h), plein = [{ z: 0, murs: mur(), cassables: vide }], souple = [{ z: 0, murs: vide, cassables: mur() }];
const marche = (...pts) => [{ pseudo: 'a', p: pts.flatMap(([x, y], i) => [100 + i * 2, x * 10, y * 10, 0, 0]) }];
const tout_droit = marche([1, -2], [1, -1], [1, 0], [1, 1], [1, 2]);

test('un joueur qui passe à travers est vu, au bon endroit', () => {
  const t = traversees(tout_droit, [], plein, plan);
  assert.equal(t.length, 1);
  assert.ok(Math.abs(t[0].x - 1) < 0.1 && Math.abs(t[0].y) < 0.15 && t[0].vy > 0.9 && !t[0].souple);
});
test('longer le mur, mourir avant ou passer par un étage différent ne compte pas', () => {
  assert.equal(traversees(marche([-3, -0.1], [-2, 0.05], [-1, -0.1], [0, -0.4]), [], plein, plan).length, 0);
  assert.equal(traversees(tout_droit, [{ victime: 'a', t: 10.1 }], plein, plan).length, 0);
  assert.equal(traversees([{ pseudo: 'a', p: tout_droit[0].p.map((v, i) => (i % 5 === 3 ? 20 : v)) }], [], plein, plan).length, 0);
});
test('mur plein : porte ouverte depuis le début, sans trace de brûlé ; mur cassable : trou au passage', () => {
  const [porte] = trousDe([], plein, plan, tout_droit, []), [trou] = trousDe([], souple, plan, tout_droit, []);
  assert.equal(porte.t, -1);
  assert.equal(porte.brut, 0);
  assert.ok(Math.abs(porte.dx) > 0.99);
  assert.ok(trou.t > 9.5 && trou.t < 10.8);
  assert.equal(trou.brut, 1);
});
test('champ de vision : arrêté par un mur, libre à travers un trou', () => {
  const voir = creerVision(plein, plan), haut = Math.PI / 2;
  assert.ok(Math.abs(voir(0, 1, -3, haut, 9) - 2.9) < 0.2);
  assert.equal(voir(0, 1, -3, -haut, 5), 5);
  assert.equal(voir(0, 1, -3, haut, 9, [{ etage: 0, x: 1, y: 0, dx: 1, dy: 0, demi: 0.5 }]), 9);
});
