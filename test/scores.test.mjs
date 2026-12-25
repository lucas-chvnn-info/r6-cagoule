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

test('score d’un joueur recroisé', async () => {
  const { sonScore } = await import('../ui/tableau-calculs.js');
  const p = { resultat: { scores: [{ profil: 'ab', kills: 9, morts: 4, assists: 2 }] } };
  assert.equal(sonScore(p, 'AB'), '9 / 4 / 2');
  assert.equal(sonScore(p, 'cd'), null);
  assert.equal(sonScore({ resultat: null }, undefined), null);
});

test('badge MVP : seulement si c’est toi', async () => {
  const { mvpHtml } = await import('../ui/tracker-vues.js');
  const scores = [j('a', true, 7, 300), j('b', false, 5, 900)];
  assert.match(mvpHtml({ moi: 'a', resultat: { scores } }), /MVP/);
  assert.equal(mvpHtml({ moi: 'b', resultat: { scores } }), '');
  assert.equal(mvpHtml({ moi: undefined, resultat: {} }), '');
});
