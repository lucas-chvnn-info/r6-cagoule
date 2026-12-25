import test from 'node:test';
import assert from 'node:assert/strict';
import { trierClips } from '../ui/bestof.js';

const clip = (nom, date, kills, court) => ({ nom, chemin: nom, date, marqueurs: kills.map((t) => ({ genre: 'kill', t })), court });

test('clips rangés par date, action, distance ou têtes', () => {
  const l = [clip('vieux', 1, [1, 2, 3, 4], { loin: 12, tetes: 1 }), clip('seul', 2, [1], { loin: 40, tetes: 1 }), clip('ecartes', 3, [1, 20, 40, 60], null), clip('vide', 4, [], { loin: null, tetes: 0 })];
  const ordre = (tri) => trierClips(l, tri).map((c) => c.nom);
  assert.deepEqual(ordre(''), ['vide', 'ecartes', 'seul', 'vieux']);
  // Quatre kills d'affilée passent devant quatre kills séparés, qui valent un seul kill
  assert.deepEqual(ordre('action'), ['vieux', 'ecartes', 'seul', 'vide']);
  assert.deepEqual(ordre('loin'), ['seul', 'vieux', 'vide', 'ecartes']);
  assert.deepEqual(ordre('tetes'), ['seul', 'vieux', 'vide', 'ecartes']);
  assert.equal(l[0].nom, 'vieux', 'la liste d’origine ne change pas');
});
