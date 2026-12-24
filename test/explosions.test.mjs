import test from 'node:test';
import assert from 'node:assert/strict';
import { DUREE, dessinerExplosion, explosionsDe } from '../ui/explosions.js';

test('explosions : à l\'heure de la brèche, sans doublon', () => {
  const g = (nom, t, x) => ({ nom, t, fin: [x, 10, 20] }), l = explosionsDe([g('Drone électrique', 1, 5), g('Charge de brèche lourde', 10, 50), g('Charge de brèche lourde', 10.1, 52), g('Grenade à impact', 3, 90), { nom: 'Grenade à impact', t: 4, fin: [0, 0, 0] }]);
  assert.deepEqual(l.map((x) => [x.t, x.x]), [[3.5, 9], [15, 5]]);
  assert.ok(l[1].force > l[0].force);
});
test('explosions : dessinées pendant leur durée, sans nombre cassé', () => {
  const x = { t: 0, x: 1, y: 2, z: 0, force: 1 }, compte = (age, oeil = [1, 2, 9]) => { const tri = []; dessinerExplosion(tri, () => {}, x, 0, age, oeil); assert.equal(tri.length % 21, 0); assert.ok(tri.every(Number.isFinite)); return tri.length; };
  assert.equal(compte(-0.1), 0);
  assert.equal(compte(DUREE + 0.1), 0);
  assert.ok(compte(0.05) > compte(1) && compte(1) > 0);
  compte(0, [1, 2, 0]);
});
