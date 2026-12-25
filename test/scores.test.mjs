import test from 'node:test';
import assert from 'node:assert/strict';
import { scoresPartie } from '../ui/tracker-vues.js';

const j = (pseudo, avec, kills, degats, morts = 1) => ({ pseudo, profil: pseudo, avec, kills, degats, morts, assists: 0, tete: 0, ops: [] });

test('tableau des scores : deux équipes, les meilleurs d’abord, un seul MVP', () => {
  const p = { resultat: { scores: [j('a', true, 2, 300), j('b', false, 7, 500), j('c', true, 7, 900), j('d', false, 1, 50)] } };
  const { nous, eux, mvp } = scoresPartie(p);
  assert.deepEqual([nous.map((x) => x.pseudo), eux.map((x) => x.pseudo), mvp.pseudo], [['c', 'a'], ['b', 'd'], 'c']);
  // Vieille partie sans scores, ou personne n'a tué
  assert.deepEqual(scoresPartie({ resultat: {} }), { nous: [], eux: [], mvp: null });
  assert.equal(scoresPartie({ resultat: { scores: [j('a', true, 0, 80)] } }).mvp, null);
});
