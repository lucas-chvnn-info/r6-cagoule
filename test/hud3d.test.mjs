import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tirsFaits, nomEtage, surBoussole } from '../ui/hud3d.js';
import { ambianceDe, MATIERES, PLAFONDS } from '../ui/ambiances.js';
import { AVEC_DECOR } from '../ui/vue3d.js';

test('balles tirées : comptées jusqu’au moment regardé', () => {
  const f = [100, 0, 108, 0, 250, 1];
  assert.deepEqual([0.5, 1, 1.08, 2.4, 9].map((t) => tirsFaits(f, t)), [0, 1, 2, 2, 3]);
  assert.equal(tirsFaits(undefined, 3), 0);
});

test('étages nommés depuis le rez-de-chaussée', () => {
  assert.deepEqual([0, 1, 2, 3].map((i) => nomEtage(i, 1)), ['Sous-sol', 'Rez-de-chaussée', '1er étage', '2e étage']);
});

test('boussole : devant en haut, à droite à droite, au bord si c’est loin', () => {
  const oeil = { x: 0, y: 0, a: Math.PI / 2 }, r = (p) => p.map((v) => Math.round(v) + 0);
  assert.deepEqual(r(surBoussole(oeil, 0, 22)), [0, -25]);
  assert.deepEqual(r(surBoussole(oeil, 11, 0)), [13, 0]);
  assert.deepEqual(r(surBoussole(oeil, 0, -300)), [0, 25]);
});

test('chaque map a son ambiance, avec des matières qui existent', () => {
  for (const m of AVEC_DECOR) {
    const a = ambianceDe(m);
    assert.notEqual(a, ambianceDe('inconnue'), m);
    for (const x of [a.cave, a.murs]) assert.ok(x[0] in MATIERES && x[1].length === 3 && (x[2] === null || x[2].length === 3), m);
    assert.ok(a.plafond[0] in PLAFONDS && a.teinte.length === 3, m);
  }
  assert.ok(readFileSync(new URL('../ui/carte3d.js', import.meta.url), 'utf8').includes('ambianceDe(plan.nom)'));
});
