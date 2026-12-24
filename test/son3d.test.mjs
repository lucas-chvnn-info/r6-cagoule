import test from 'node:test';
import assert from 'node:assert/strict';
import { creerPas, entendre, oreilleDe, tirsEntre } from '../ui/son3d.js';

test('tirs partis entre deux images, une seule fois chacun', () => {
  const j = [{ f: [100, 0, 150, 0, 200, 1] }, { f: [120, 1] }, {}];
  assert.deepEqual(tirsEntre(j, 1, 1.5), [{ t: 1.2, i: 1, arme: 1 }, { t: 1.5, i: 0, arme: 0 }]);
  assert.deepEqual(tirsEntre(j, 1.5, 2), [{ t: 2, i: 0, arme: 1 }]);
});
test('un tir s\'entend du bon côté, et de moins en moins loin', () => {
  // Regard vers +x : +y est à gauche
  const o = { x: 0, y: 0, z: 0, a: 0 }, g = entendre({ x: 0, y: 10, z: 0 }, o), d = entendre({ x: 0, y: -10, z: 0 }, o), loin = entendre({ x: 30, y: 0, z: 0 }, o);
  assert.ok(g.cote < -0.8 && d.cote > 0.8 && Math.abs(loin.cote) < 0.01);
  assert.ok(loin.force < g.force && loin.clarte < g.clarte);
  assert.equal(entendre({ x: 60, y: 0, z: 0 }, o), null);
  assert.equal(entendre({ x: 0, y: 10, z: 0 }, { ...o, a: null }).cote, 0);
  assert.equal(oreilleDe({ r: [100, 900, 0, 0] }, { x: 10, y: 20, z: 0, r: 0 }, 1).a, Math.PI / 2);
});

test('pas : au rythme de la course, aucun à l\'arrêt ni pendant un saut du replay', () => {
  const compter = (vit) => { const pas = creerPas(), l = []; for (let t = 1; t < 5; t += 1 / 60) l.push(...pas(1, (_, x) => ({ x: vit * x, y: 0, z: 0 }), t - 1 / 60, t)); return l; };
  const court = compter(4.5), marche = compter(1.8);
  assert.ok(court.length >= 9 && court.length <= 13, `${court.length} pas de course en 4 s`);
  assert.ok(marche.length >= 5 && marche.length <= 9 && marche[0].force < court[0].force);
  assert.equal(compter(0).length, 0);
  assert.equal(compter(30).length, 0);
  assert.deepEqual(creerPas()(2, () => null, 1, 1.02), []);
});
