import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { etageDe, regrouper, pointsDe, resumer } from '../ui/chaleur.js';
import { PLANS, fondMap, planDe } from '../ui/maps.js';

const p = (kill, x, y, z = 0, plus = {}) => ({ kill, moi: [x, y, z], ...plus });

test('chaleur : groupes par endroit, étage et genre', () => {
  const g = regrouper([p(false, 0, 0), p(false, 10, 5), p(false, 12, 0), p(false, 5, 5, 40), p(true, 5, 5), p(false, 300, 0)]);
  assert.deepEqual(g.map((x) => [x.kill, x.points.length]).sort((a, b) => b[1] - a[1])[0], [false, 3]);
  assert.equal(g.length, 4);
  assert.equal(g.reduce((s, x) => s + x.points.length, 0), 6);
  assert.deepEqual(regrouper([]), []);
});

test('chaleur : filtres et résumé', () => {
  const manches = [
    { map: 'Bank', attaque: true, operateur: 'Ash', lieux: [p(true, 0, 0), p(false, 1, 1, 0, { headshot: true })] },
    { map: 'Bank', attaque: false, operateur: 'Mute', lieux: [p(false, 2, 2)] },
    { map: 'Villa', attaque: false, operateur: 'Mute', lieux: [p(false, 2, 2)] },
  ];
  assert.equal(pointsDe(manches, { map: 'Bank' }).length, 3);
  assert.equal(pointsDe(manches, { map: 'Bank', camp: 'defense' }).length, 1);
  const morts = pointsDe(manches, { map: 'Bank', genre: 'mort' });
  const r = resumer(regrouper(morts)[0]);
  assert.equal(r.titre, '2 morts ici');
  assert.deepEqual(r.details, ['1 en attaque, 1 en défense', '1 dans la tête']);
  assert.deepEqual(resumer({ kill: true, points: pointsDe(manches, { map: 'Bank', genre: 'kill' }) }).details, ['En attaque', 'Avec Ash']);
});

test('chaleur : rapide même avec beaucoup de points', () => {
  const l = Array.from({ length: 1500 }, (_, i) => p(i % 2 === 0, (i * 37) % 900, (i * 91) % 700, (i % 3) * 30)), t = performance.now();
  assert.equal(regrouper(l).reduce((s, x) => s + x.points.length, 0), 1500);
  assert.ok(performance.now() - t < 1500);
});

test('plans : images présentes, étages du bas vers le haut, un seul rez-de-chaussée', () => {
  const la = (f) => existsSync(new URL(`../ui/cartes/${f}`, import.meta.url));
  assert.equal(Object.keys(PLANS).length, 14);
  for (const [nom, p] of Object.entries(PLANS)) {
    for (const f of [p.dehors, `${nom}-mini.webp`, ...p.etages.map((n) => n.img)]) assert.ok(la(f), f);
    assert.equal(p.etages.filter((n) => n.rdc).length, 1, nom);
    p.etages.forEach((n, i) => {
      assert.ok(!i || n.z > p.etages[i - 1].z, nom);
      assert.ok(n.cadre[2] - n.cadre[0] > 10 && n.cadre[3] - n.cadre[1] > 10, `${nom} étage ${i}`);
    });
  }
  assert.ok(planDe('Kafe') && planDe('Nighthaven Labs'));
  assert.equal(fondMap('Map inconnue'), '');
});

test('plans : un point va à son étage, ou au rez-de-chaussée s\'il est dehors', () => {
  const p = planDe('Oregon'), [a, b, c, d] = p.etages[0].cadre, milieu = [(a + c) * 5, (b + d) * 5];
  assert.deepEqual([-32, 3, 36].map((z) => etageDe(p, [...milieu, z])), [0, 1, 2]);
  // Le terrain descend plus bas que le bâtiment
  assert.equal(etageDe(p, [(a - 20) * 10, b * 10, -30]), 1);
  assert.equal(etageDe(null, [0, 0, 0]), 0);
});
