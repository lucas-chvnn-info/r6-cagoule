import test from 'node:test';
import assert from 'node:assert/strict';
import { equipeHtml, placeEquipe } from '../ui/equipe.js';

const j = (profil, avec, kills, degats, morts = 2) => ({ profil, pseudo: profil.toUpperCase(), avec, kills, degats, morts, assists: 0, tete: 0, ops: [] });
const partie = (date_ms, scores, plus = {}) => ({ date_ms, moi: 'moi', resultat: { partiel: false, scores, ...plus } });

test('place dans l’équipe : rang, MVP, part des kills et coéquipiers', () => {
  const l = [
    partie(1, [j('moi', true, 8, 800), j('ami', true, 2, 200), j('x', false, 5, 500)]),
    partie(2, [j('moi', true, 3, 300), j('ami', true, 6, 600), j('x', false, 1, 100)]),
    partie(3, [j('moi', true, 4, 500), j('ami', true, 4, 300), j('x', false, 9, 900)]),
  ];
  const e = placeEquipe(l);
  assert.deepEqual([e.parties, e.places, e.mvp], [3, [2, 1, 0, 0, 0], 1]);
  assert.equal(e.kills, 15 / 27);
  assert.deepEqual(e.potes, [{ profil: 'ami', pseudo: 'AMI', parties: 3, kd: 2, degats: 367 }]);
  assert.match(equipeHtml(e), /56 %/);
});

test('place dans l’équipe : parties incomplètes, noms cachés et trop peu de parties', () => {
  const s = [j('moi', true, 0, 0), j('pseudo:caché', true, 0, 0)];
  assert.equal(placeEquipe([partie(1, s), partie(2, s)]), null);
  assert.equal(placeEquipe([1, 2, 3].map((d) => partie(d, s, { partiel: true }))), null);
  assert.equal(placeEquipe([{ date_ms: 1, moi: 'moi', resultat: null }]), null);
  const e = placeEquipe([1, 2, 3].map((d) => partie(d, s)));
  assert.deepEqual([e.mvp, e.kills, e.degats, e.potes], [0, null, null, []]);
  assert.match(equipeHtml(e), /–/);
});
