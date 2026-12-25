import test from 'node:test';
import assert from 'node:assert/strict';
import { estMvp, filtrerParties } from '../ui/tracker.js';

const s = (profil, kills, degats = 100) => ({ profil, kills, degats, morts: 1 });
const l = [
  { partie: 'a', moi: 'moi', map: 'Bank', joueurs: [{ pseudo: 'Kalls.FPS' }], resultat: { nous: 4, eux: 1, scores: [s('moi', 9), s('x', 3)] } },
  { partie: 'b', moi: 'moi', map: 'Bank', joueurs: [{ pseudo: 'Nox' }], resultat: { nous: 2, eux: 4, scores: [s('moi', 3), s('x', 3, 500)] } },
  { partie: 'c', moi: 'moi', map: 'Lair', joueurs: [{ pseudo: 'kalls2' }], resultat: { nous: 3, eux: 3 } },
  { partie: 'd', moi: 'moi', map: null, resultat: null },
];
const noms = (f) => filtrerParties(l, f).map((p) => p.partie).join('');

test('filtres de l’historique', () => {
  assert.equal(filtrerParties(l, {}), l);
  assert.deepEqual([noms({ issue: 'v' }), noms({ issue: 'd' }), noms({ issue: 'mvp' }), noms({ map: 'Bank' })], ['a', 'b', 'a', 'ab']);
  assert.deepEqual([noms({ joueur: ' KALLS ' }), noms({ joueur: 'nox', issue: 'v' }), noms({ map: 'Lair', issue: 'd' })], ['ac', '', '']);
  // À kills égaux, les dégâts décident
  assert.deepEqual(l.map(estMvp), [true, false, false, false]);
});
