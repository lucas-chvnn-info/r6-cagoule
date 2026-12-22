import test from 'node:test';
import assert from 'node:assert/strict';
import { bilan, derniereSession, lundi, progresRang, semaine } from '../ui/accueil.js';

const p = (quand, nous, eux, plus = {}) => ({ date_ms: new Date(quand).getTime(), map: 'Bank', resultat: { nous, eux, kills: 6, morts: 3, ...plus } });

test('bilan : les parties relues (score seul) ne faussent pas le KD', () => {
  const b = bilan([p('2026-12-21T20:00', 4, 1), p('2026-12-21T21:00', 2, 4, { kills: 0, morts: 0, partiel: true }), p('2026-12-21T22:00', 3, 3), { date_ms: 1 }]);
  assert.deepEqual([b.parties, b.gagnees, b.perdues, b.kills, b.kd], [3, 1, 1, 12, 2]);
  assert.equal(bilan([]).kd, null);
});
test('dernière session : elle passe minuit et s\'arrête à une longue pause', () => {
  const l = [p('2026-12-20T15:00', 4, 0), p('2026-12-21T23:30', 4, 1), p('2026-12-22T00:20', 1, 4), p('2026-12-21T22:40', 4, 2)];
  assert.deepEqual(derniereSession(l).map((x) => new Date(x.date_ms).getHours()), [0, 23, 22]);
  assert.deepEqual(derniereSession([]), []);
});
test('semaine : du lundi au dimanche, même au changement d\'heure', () => {
  const maintenant = new Date('2026-10-25T18:00'); // dimanche du passage à l'heure d'hiver
  assert.equal(lundi(0, maintenant).getDate(), 19);
  const s = semaine([p('2026-10-19T00:00', 4, 1), p('2026-10-25T23:59', 1, 4), p('2026-10-26T00:00', 4, 0), p('2026-10-18T23:59', 4, 0)], 0, maintenant);
  assert.equal(s.parties.length, 2);
  assert.deepEqual(s.jours.map((j) => j.parties), [1, 0, 0, 0, 0, 0, 1]);
  assert.ok(s.jours[6].aujourdhui && !s.jours[6].futur);
  assert.equal(semaine([], 1, maintenant).debut.getDate(), 12);
});
test('rang : avancée dans la division', () => {
  assert.deepEqual(progresRang(21, 3140), { part: 0.4, reste: 60 });
  assert.deepEqual(progresRang(0, 0), { part: 0, reste: null });
  assert.equal(progresRang(36, 5210).part, 1);
});
