import test from 'node:test';
import assert from 'node:assert/strict';
import { DUREE, dessinerExplosion, dessinerFumee, explosionsDe, fumeesDe, volutes } from '../ui/explosions.js';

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
test('fumée : ouverte après le lancer, arrêtée par un mur, sans nombre cassé', () => {
  const [f, ...reste] = fumeesDe([{ nom: 'Grenade fumigène', t: 20, fin: [10, 20, 30] }, { nom: 'Grenade à gaz', t: 5, fin: [1, 1, 1] }]);
  assert.deepEqual([f.t, f.fin, f.x, reste.length], [22.5, 32.5, 1, 0]);
  // Un mur à 1 m vers l'est : aucune volute ne le dépasse
  const l = volutes((a) => (Math.cos(a) > 0 ? 1 / Math.max(0.01, Math.cos(a)) : 9));
  assert.ok(l.every((v) => v[0] < 0.8) && l.some((v) => v[0] < -1.5));
  for (const t of [22.5, 23, 28, 32.4]) { const tri = []; dessinerFumee(tri, f, l, 3, t, [1, 2, 3.5]); assert.ok(tri.length && tri.length % 21 === 0 && tri.every(Number.isFinite)); }
  const tri = []; dessinerFumee(tri, f, l, 3, 40, [0, 0, 9]); assert.equal(tri.length, 0);
});
