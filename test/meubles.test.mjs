import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { decoder } from '../ui/vue3d.js';

test('meubles de chaque map : jamais dans un mur, une part raisonnable de l\'étage', () => {
  const dossier = new URL('../ui/cartes/', import.meta.url);
  for (const f of readdirSync(dossier).filter((x) => x.endsWith('.json'))) {
    const d = JSON.parse(readFileSync(new URL(f, dossier), 'utf8')), n = d.l * d.h;
    let total = 0;
    for (const e of d.niveaux) {
      const m = decoder(e.meubles, n), murs = decoder(e.murs, n), aire = m.reduce((a, b) => a + b, 0) * (e.zone[2] / d.l) ** 2;
      assert.equal(m.length, n);
      assert.equal(m.findIndex((x, i) => x && murs[i]), -1, `${f} : meuble dans un mur`);
      assert.ok(aire < 200, `${f} : ${aire} m²`);
      total += aire;
    }
    assert.ok(total > 10, `${f} : ${total} m²`);
  }
});
