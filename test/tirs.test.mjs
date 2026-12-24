import test from 'node:test';
import assert from 'node:assert/strict';
import { meurtrieres } from '../ui/tirs.js';
import { etatJoueur } from '../ui/vue3d.js';

const l = 200, h = 200, plan = { zone: [-10, -10, 20, 20], l, h }, ligne = () => { const m = new Uint8Array(l * h); for (let j = 99; j <= 101; j++) for (let i = 40; i < 160; i++) m[j * l + i] = 1; return m; };
const vide = new Uint8Array(l * h), souple = [{ z: 0, murs: vide, cassables: ligne() }], dur = [{ z: 0, murs: ligne(), cassables: vide }];
const joueurs = [{ pseudo: 'a', p: [0, 10, -40, 0, 0, 10, 10, -40, 0, 0] }, { pseudo: 'b', p: [0, 10, 40, 0, 0, 10, 10, 40, 0, 0] }], coup = { t: 0.5, tireur: 'a', victime: 'b', tete: true };

test('touché derrière un mur cassable : un trou sur la ligne de tir, à hauteur de tête', () => {
  const [t, ...reste] = meurtrieres([coup, { ...coup, t: 0.6 }], joueurs, souple, plan, [], etatJoueur);
  assert.equal(reste.length, 0);
  assert.ok(Math.abs(t.x - 1) < 0.1 && Math.abs(t.y) < 0.15 && Math.abs(t.dx) > 0.99);
  assert.ok(t.bas > 1.2 && t.haut < 1.9 && t.t < 0.5);
});
test('mur plein ou trou déjà ouvert : rien de plus', () => {
  assert.equal(meurtrieres([coup], joueurs, dur, plan, [], etatJoueur).length, 0);
  assert.equal(meurtrieres([coup], joueurs, souple, plan, [{ etage: 0, t: 0, x: 1, y: 0, dx: 1, dy: 0, demi: 0.6 }], etatJoueur).length, 0);
});
