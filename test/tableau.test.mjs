import test from 'node:test';
import assert from 'node:assert/strict';
import { leursOperateurs, menace, prochaine, rangPour } from '../ui/tableau-calculs.js';

const m = (manche, attaque, nous, eux, ops = []) => ({ manche, attaque, nous, eux, moi: 'moi', joueurs: [{ pseudo: 'moi', equipe: 1, operateur: 'Ash' }, ...ops.map((operateur, i) => ({ pseudo: 'e' + i, equipe: 0, operateur }))] });

test('manche suivante : trois par camp, puis alternance en prolongation', () => {
  assert.deepEqual(prochaine([m(1, true, 1, 0)]), { manche: 2, attaque: true });
  assert.deepEqual(prochaine([m(3, true, 2, 1)]), { manche: 4, attaque: false });
  assert.deepEqual(prochaine([m(5, false, 3, 2)]), { manche: 6, attaque: false });
  assert.deepEqual(prochaine([m(6, false, 3, 3)]), { manche: 7, attaque: null });
  assert.deepEqual(prochaine([m(7, false, 4, 3)]), { manche: 8, attaque: true });
  assert.deepEqual(prochaine([m(2, null, 1, 1)]), { manche: 3, attaque: null });
});
test('partie finie : plus de manche suivante', () => {
  assert.equal(prochaine([m(4, false, 4, 0)]), null);
  assert.equal(prochaine([m(9, true, 4, 5)]), null);
  assert.equal(prochaine([]), null);
});
test('leurs opérateurs : seulement le bon camp et la bonne équipe', () => {
  assert.deepEqual(leursOperateurs([m(1, true, 1, 0, ['Doc', 'Mute']), m(2, true, 2, 0, ['Doc', 'Azami']), m(4, false, 2, 2, ['Sledge'])], true), [{ nom: 'Doc', fois: 2 }, { nom: 'Azami', fois: 1 }, { nom: 'Mute', fois: 1 }]);
});
test('menace : seulement si un adversaire se détache', () => {
  const e = [{ pseudo: 'a' }, { pseudo: 'b' }];
  assert.deepEqual(menace(e, { a: { k: 6 }, b: { k: 4 } }), { pseudo: 'a', kills: 6 });
  assert.equal(menace(e, { a: { k: 6 }, b: { k: 5 } }), null);
  assert.equal(menace(e, { a: { k: 2 }, b: { k: 0 } }), null);
});
test('rang : celui du mode joué quand il est connu', () => {
  const s = { rang: 21, points: 3000, niveau: 9, solo_duo: { rang: 25, points: 3400 } };
  assert.deepEqual([rangPour(s, 'solo_duo').rang, rangPour(s, 'solo_duo').niveau, rangPour(s, 'flex').rang, rangPour({ rang: 3 }, 'solo_duo').rang, rangPour(null, 'flex')], [25, 9, 21, 3, null]);
});
