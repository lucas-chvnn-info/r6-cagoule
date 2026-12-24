import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nomJour, parFrequence, parJour } from '../ui/clips-jours.js';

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
