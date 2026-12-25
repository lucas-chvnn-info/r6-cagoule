import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detailsCourts, texteClip, nomJour, parFrequence, parJour, partiesParJour } from '../ui/jours.js';

const ici = new Date(2026, 11, 24, 0, 30), le = (...x) => new Date(...x);

test('nom du jour, même juste après minuit', () => {
  assert.equal(nomJour(le(2026, 11, 24, 0, 5), ici), "Aujourd'hui");
  assert.equal(nomJour(le(2026, 11, 23, 23, 59), ici), 'Hier');
  assert.match(nomJour(le(2026, 11, 21, 12), ici), /^Lundi 21 décembre$/);
  assert.match(nomJour(le(2025, 11, 21, 12), ici), /2025$/);
});

test('clips rangés par jour avec leur résumé', () => {
  const c = (nom, d) => ({ nom, date: d.getTime() / 1000 });
  const l = parJour([c('ACE · Ash · Bank · moi', le(2026, 11, 24, 0, 10)), c('3K · Ash · Bank · moi', le(2026, 11, 23, 20)), c('2K · Doc · Oregon · moi', le(2026, 11, 23, 19))], ici);
  assert.deepEqual(l.map((x) => [x.nom, x.resume, x.clips.length]), [["Aujourd'hui", '1 clip · 1 ACE', 1], ['Hier', '2 clips · 1 3K', 2]]);
  assert.deepEqual(parFrequence(['b', 'a', 'a']), [['a', 2], ['b', 1]]);
});

test('parties rangées par jour avec leur bilan', () => {
  const p = (partie, d, nous, eux, kills, morts, partiel = false) => ({ partie, date_ms: d.getTime(), resultat: { nous, eux, kills, morts, partiel } });
  const l = partiesParJour([p('a', le(2026, 11, 23, 22), 4, 2, 6, 3), p('b', le(2026, 11, 23, 21), 3, 4, 2, 5), p('c', le(2026, 11, 23, 20), 4, 0, 0, 0, true), { partie: 'd', date_ms: le(2026, 11, 22, 20).getTime() }], new Map([['a', 23], ['b', -18]]), ici);
  assert.deepEqual(l.map(({ parties, ...x }) => [parties.length, x]), [[3, { nom: 'Hier', v: 2, d: 1, kd: 1, points: 5 }], [1, { nom: 'Mardi 22 décembre', v: 0, d: 0, kd: null, points: null }]]);
});

test('tuile et recherche d’un clip', () => {
  const c = { nom: '3K · Ash · Bank · Moi', jeu: 'R6', court: { armes: ['R4-C', 'M45 MEUSOC'], tetes: 2, loin: 28, clutch: 2 }, marqueurs: [{ genre: 'kill', detail: 'Rival_1' }] };
  assert.equal(detailsCourts(c.court), 'R4-C + M45 MEUSOC · 2 têtes · 28 m');
  assert.equal(detailsCourts({ armes: [], tetes: 1, loin: null }), '1 tête');
  assert.equal(detailsCourts({ armes: ['MP7'], ouverture: true }), '1er kill · MP7');
  assert.ok(texteClip({ ...c, court: { ouverture: true } }).includes('premier kill'));
  assert.equal(detailsCourts(null), '');
  for (const q of ['r4-c', 'rival_1', 'clutch', 'bank']) assert.ok(texteClip(c).includes(q), q);
  assert.ok(!texteClip({ nom: 'x', jeu: 'R6' }).includes('clutch'));
  assert.ok(texteClip({ ...c, court: { site: '1F Kitchen<br/>1F Cafeteria' } }).includes('kitchen 1f cafeteria'));
  assert.ok(!texteClip({ nom: 'x', jeu: 'R6', court: { site: null } }).includes('null'));
});
