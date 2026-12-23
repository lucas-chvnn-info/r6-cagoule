import test from 'node:test';
import assert from 'node:assert/strict';
import { leursOperateurs, menace, premiersKills, prochaine, rangPour, tesMeilleurs, toiSur } from '../ui/tableau-calculs.js';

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
  // La source donne le solo/duo, mais pas pour ce joueur : non classé là, son rang flex reste à part
  assert.deepEqual([rangPour({ rang: 3, points: 9 }, 'solo_duo', true).rang, rangPour({ rang: 3, points: 9 }, 'solo_duo', true).flex.rang, rangPour(s, 'solo_duo').flex.rang], [0, 3, 21]);
});

const partie = (nom, map, nous, eux, detail = []) => ({ partie: nom, map, date_ms: 1, resultat: { nous, eux, detail } }), d = (op, kills, mort, attaque = true) => ({ op, kills, mort, attaque });
test('toi sur la map : sans la partie en cours', () => {
  const l = [partie('a', 'Bank', 4, 1), partie('b', 'Bank', 2, 4), partie('c', 'Villa', 4, 0), partie('d', 'Bank', 3, 2)];
  assert.deepEqual(toiSur(l, 'Bank', 'd'), { gagnees: 1, perdues: 1 });
  assert.equal(toiSur(l, 'Lair', 'd'), null);
});
test('tes meilleurs opérateurs : bon camp, bonne map, au moins 3 manches', () => {
  const l = [partie('a', 'Bank', 4, 1, [d('Ash', 2, true), d('Ash', 2, true), d('Ash', 1, false), d('Ace', 0, true), d('Ace', 1, true), d('Ace', 0, true), d('Fuze', 5, false), d('Doc', 3, false, false)]), partie('b', 'Villa', 4, 1, [d('Fuze', 5, false), d('Fuze', 5, false)])];
  assert.deepEqual(tesMeilleurs(l, 'Bank', true), [{ nom: 'Ash', kd: 2.5, manches: 3 }, { nom: 'Ace', kd: 1 / 3, manches: 3 }]);
  assert.deepEqual(tesMeilleurs([], 'Bank', true), []);
});

test('premiers kills : la plus ancienne mort de la manche, et la proie si elle se détache', () => {
  const joueurs = [{ pseudo: 'moi', equipe: 1 }, { pseudo: 'a', equipe: 0 }, { pseudo: 'b', equipe: 0 }], f = (...feed) => ({ moi: 'moi', joueurs, feed });
  assert.deepEqual(premiersKills([f([90, 'moi'], [40, 'a']), f([10, 'a']), f([5, 'moi'], [9, 'b']), f()]), { nous: 2, eux: 1, proie: { pseudo: 'a', fois: 2 } });
  assert.equal(premiersKills([f([1, 'a']), f([1, 'a']), f([1, 'b']), f([1, 'b'])]).proie, null);
  assert.deepEqual(premiersKills([]), { nous: 0, eux: 0, proie: null });
});
