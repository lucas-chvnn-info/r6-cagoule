import test from 'node:test';
import assert from 'node:assert/strict';
import { resumerSemaine } from '../ui/carte-semaine.js';

test('carte de la semaine : chiffres et préférés', () => {
  const p = (map, nous, eux, kills, morts, operateurs, partiel = false) => ({ map, resultat: { nous, eux, kills, morts, operateurs, partiel } });
  const d = resumerSemaine({
    jours: [1, 0, 0, 2, 0, 0, 0],
    parties: [p('Bank', 4, 1, 8, 4, ['Ash', 'Doc', 'Ash', '']), p('Lair', 2, 4, 2, 6, ['Doc', 'Ash']), p('Bank', 4, 3, 0, 0, [], true), { map: 'Villa' }], genres: ['2K', '4K', '4K', ''],
  });
  assert.deepEqual([d.parties, d.gagnees, d.perdues, d.kd, d.kills, d.operateur, d.map, d.clips], [3, 2, 1, 1, 10, 'Ash', 'Bank', 4]);
  assert.deepEqual(d.meilleur, ['4K', 2]);
});
test('carte de la semaine : semaine vide', () => {
  const d = resumerSemaine({ jours: Array(7).fill(0) });
  assert.deepEqual([d.parties, d.kd, d.operateur, d.map, d.meilleur], [0, null, null, null, null]);
});
