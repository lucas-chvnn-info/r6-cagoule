import test from 'node:test';
import assert from 'node:assert/strict';
import { bilanMorts, commentMort, exploit, momentsCles, mortsPartie, passagesLieu, resumePartie } from '../ui/moments.js';

const joueurs = [['moi', 0], ['ami', 0], ['x', 1], ['y', 1], ['z', 1]].map(([pseudo, equipe]) => ({ pseudo, equipe }));
const m = (t, tueur, victime) => ({ t, tueur, victime });
const vue = (morts, plus = {}) => ({ moi: 'moi', gagnee: true, joueurs, morts, chrono: [[0, 45], [45, 180]], ...plus });

test('moments : clutch gagné, multi-kill et vengeance', () => {
  const l = momentsCles(vue([m(50, 'y', 'ami'), m(55, 'moi', 'y'), m(70, 'moi', 'x'), m(80, 'moi', 'z')]));
  assert.deepEqual(l.map((x) => x.genre), ['clutch', 'premier', 'multi', 'venge'].sort((a, b) => l.findIndex((x) => x.genre === a) - l.findIndex((x) => x.genre === b)));
  assert.equal(l.find((x) => x.genre === 'clutch').titre, '1 contre 3 gagné : Toi');
  assert.equal(l.find((x) => x.genre === 'multi').titre, '3 kills : Toi');
  assert.ok(l.every((x, i) => !i || x.t >= l[i - 1].t));
});
test('moments : mort vengée ou non, désamorceur, tir allié ignoré', () => {
  assert.equal(momentsCles(vue([m(50, 'x', 'moi'), m(58, 'ami', 'x')])).find((x) => x.genre === 'mort').titre, 'Ta mort, vengée par ami');
  assert.equal(momentsCles(vue([m(50, 'x', 'moi'), m(62, 'ami', 'x')])).find((x) => x.genre === 'mort').titre, 'Ta mort');
  assert.ok(!momentsCles(vue([m(50, 'ami', 'moi')])).some((x) => x.genre === 'premier'));
  assert.equal(momentsCles(vue([], { chrono: [[0, 45], [45, 180], [120, 45]] }))[0].t, 120);
});
test('moments : jamais plus que demandé, rien sans mort', () => {
  assert.deepEqual(momentsCles(vue([])), []);
  assert.equal(momentsCles(vue([m(50, 'y', 'ami'), m(55, 'moi', 'y'), m(70, 'moi', 'x'), m(80, 'z', 'moi')]), 2).length, 2);
});

test('résumé : tes séries par tes yeux, ta mort par ceux du tueur, dans l’ordre', () => {
  const l = resumePartie([
    { manche: 2, vue: vue([m(60, 'x', 'ami'), m(90, 'moi', 'x')]) },
    { manche: 1, vue: vue([m(50, 'moi', 'x'), m(54, 'moi', 'y'), m(54.8, 'z', 'moi')]) },
  ]);
  assert.deepEqual(l.map((x) => [x.manche, x.yeux, x.titre]), [[1, 'moi', 'Tes 2 kills'], [1, 'z', 'Ta mort, vue par z'], [2, 'moi', 'Tu élimines x']]);
  assert.deepEqual([l[0].de, l[0].a], [46.5, 54.8]);
  assert.ok(l.every((x) => x.a > x.de && !('poids' in x)));
});
test('résumé : pas plus long que demandé, les plus beaux gardés', () => {
  const l = resumePartie([1, 2, 3].map((manche) => ({ manche, vue: vue(manche === 3 ? [m(50, 'moi', 'x'), m(51, 'moi', 'y'), m(52, 'moi', 'z')] : [m(50, 'moi', 'x')]) })), 2);
  assert.equal(l.length, 2);
  assert.equal(l[1].titre, 'Tes 3 kills');
  assert.deepEqual(resumePartie([{ manche: 1, vue: vue([]) }]), []);
});

test('exploits : flick et kill d\'une seule balle', () => {
  // Le tueur regarde à 90° de sa cible, puis dessus 0,3 s plus tard
  const p = (x, y) => [0, x, y, 0, 0, 90, x, y, 0, 0, 105, x, y, 0, 0, 200, x, y, 0, 0], r = (avant) => [900, avant, 0, 4, 960, avant, 0, 4, 985, 0, 0, 4, 1100, 0, 0, 4];
  const v = (avant, f, tete = true) => ({ moi: 'a', chrono: [], gagnee: null, morts: [{ t: 10, tueur: 'a', victime: 'b', headshot: tete }], coups: [{ t: 10, tireur: 'a', victime: 'b', degats: 100, tete }], joueurs: [{ pseudo: 'a', equipe: 0, p: p(10, 10), r: r(avant), f }, { pseudo: 'b', equipe: 1, p: p(90, 10), r: r(1800), f: [] }] });
  const m = (x) => exploit(x, x.morts[0]);
  assert.deepEqual(m(v(900, [990, 0, 1000, 0])), { genre: 'flick', angle: 90 });
  assert.deepEqual(m(v(50, [1000, 0])), { genre: 'balle' });
  assert.equal(m(v(50, [990, 0, 1000, 0])), null);
  assert.equal(m(v(50, [1000, 0], false)), null);
  assert.equal(m(v(900, [])), null);
  assert.ok(momentsCles(v(900, [1000, 0])).some((x) => x.titre === 'Flick de 90° : Toi'));
});

test('mes morts : vues par le tueur, avec distance, côté et riposte', () => {
  // Regard vers +x (0°) ; le tueur est à 10 m derrière, puis devant
  const j = (pseudo, equipe, x, plus) => ({ pseudo, equipe, p: [490, x, 0, 0, 0, 500, x, 0, 0, 0], ...plus });
  const faire = (x, f) => vue([m(50, 'x', 'moi')], { coups: [{ t: 49.8, tireur: 'x', victime: 'moi' }], joueurs: [j('moi', 0, 0, { r: [4800, 0, 0, 0, 5000, 0, 0, 0], f }), j('x', 1, x, { r: [4800, x < 0 ? 0 : 1800, 0, 0, 5000, x < 0 ? 0 : 1800, 0, 0] })] });
  assert.equal(mortsPartie([{ manche: 2, vue: faire(-100, [100, 1]) }])[0].detail, '10 m · dans ton dos · sans riposte');
  // Tué par un C4 : ni distance de tir, ni côté, ni « sans riposte »
  const c4 = faire(-100, [100, 1]);
  c4.morts = c4.morts.map((x) => ({ ...x, par: 'C4' }));
  assert.equal(mortsPartie([{ manche: 2, vue: c4 }])[0].detail, 'C4');
  assert.equal(exploit(c4, c4.morts[0]), null);
  const l = mortsPartie([{ manche: 3, vue: faire(100, [4900, 1]) }]);
  assert.deepEqual([l[0].manche, l[0].yeux, l[0].titre, l[0].detail], [3, 'x', 'Tué par x', '10 m · face à toi · tu as tiré']);
  assert.equal(commentMort(vue([m(50, 'x', 'moi')]), m(50, 'x', 'moi')), null);
  // Tué par personne : ta propre vue ; partie sans mort : rien
  assert.equal(mortsPartie([{ manche: 1, vue: vue([m(50, 'moi', 'moi')]) }])[0].yeux, 'moi');
  assert.deepEqual(mortsPartie([{ manche: 1, vue: vue([m(50, 'moi', 'x')]) }]), []);
});

test('passages d\'un endroit : le bon kill ou la bonne mort de chaque manche', () => {
  const v = vue([m(20.4, 'moi', 'y'), m(50.7, 'moi', 'x'), m(80.2, 'z', 'moi')]);
  const l = passagesLieu([{ manche: 1, vue: v, point: { kill: true, t: 50, sous: '16 déc. · manche 4' } }, { manche: 2, vue: v, point: { kill: false, t: 80, sous: 'a' } }, { manche: 3, vue: v, point: { kill: true, t: 65 } }]);
  assert.deepEqual(l.map((x) => [x.manche, x.yeux, x.titre, x.sous]), [[1, 'moi', 'Ton kill sur x', '16 déc. · manche 4'], [2, 'z', 'Tué par z', 'a']]);
  assert.ok(l[0].de < 50.7 && l[0].a > 50.7);
});

test('bilan des morts en une ligne', () => {
  assert.equal(bilanMorts([{ detail: '3 m · dans ton dos · sans riposte' }, { detail: '9 m · face à toi · tu as tiré' }, { detail: '' }]), '3 morts · 1 dans ton dos · 1 sans riposte');
  assert.equal(bilanMorts([{ detail: '9 m' }]), '1 mort');
});
