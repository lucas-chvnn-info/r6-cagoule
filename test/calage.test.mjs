import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decorColle, tempsDeJeu, tempsReel } from '../ui/calage.js';
import { chronoA, phases, poses, debutAction, decoder } from '../ui/vue3d.js';

test('un trou dans le chrono n\'est pas une pose du désamorceur', () => {
  const s = [[0, 44], [44, 179], [70, 127]];
  assert.deepEqual(chronoA(s, 70), { texte: '2:07', phase: 'Action' });
  assert.deepEqual(poses(s), []);
  assert.equal(debutAction(s), 44);
  assert.deepEqual(poses([[0, 44], [44, 179], [120, 44]]), [120]);
  assert.equal(chronoA([[0, 44], [44, 179], [120, 44]], 125).phase, 'Désamorceur posé');
  // Un saut de plus avant la préparation ; un replay qui commence pendant l'action
  assert.deepEqual(phases([[0, 20], [10, 44], [54, 179]]).map((p) => p.phase), ['Préparation', 'Préparation', 'Action']);
  assert.equal(chronoA([[0, 150]], 5).phase, 'Action');
});

const plan = () => JSON.parse(readFileSync(new URL('../ui/cartes/nighthaven-labs.json', import.meta.url)));
/** Joueurs inventés : les défenseurs passent de case libre en case libre du rez-de-chaussée */
function partie(p, [dx, dy, dz]) {
  const n = p.niveaux.find((x) => x.rdc), m = decoder(n.murs, p.l * p.h), [x0, y0, L, H] = p.zone;
  let g = 7;
  const hasard = () => (g = (g * 16807) % 2147483647) / 2147483647;
  const xs = [], ys = [];
  for (let i = 0; i < m.length; i += 5) if (m[i]) { xs.push(i % p.l); ys.push((i / p.l) | 0); }
  const b = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const joueurs = Array.from({ length: 10 }, (_, k) => {
    const q = [];
    for (let t = 0; t < 420; t += 5) {
      let x, y;
      do { x = b[0] + hasard() * (b[1] - b[0]); y = b[2] + hasard() * (b[3] - b[2]); } while (m[Math.floor(y) * p.l + Math.floor(x)]);
      q.push(t, (x0 + (x / p.l) * L + dx + (k > 4 ? 300 : 0)) * 10, (y0 + H - (y / p.h) * H + dy) * 10, n.z + dz * 10, 0);
    }
    return { pseudo: `j${k}`, equipe: k < 5 ? 0 : 1, p: q };
  });
  return { joueurs, chrono: [[0, 44], [44, 179]] };
}
test('décor bien placé : gardé ; map posée ailleurs ou plus haut : refusé ; sans positions : gardé', () => {
  const p = plan();
  assert.equal(decorColle(p, partie(p, [0, 0, 0]), decoder), true);
  assert.equal(decorColle(p, partie(p, [180, -95, 0]), decoder), false);
  assert.equal(decorColle(p, partie(p, [0, 0, 60]), decoder), false);
  assert.equal(decorColle(p, { joueurs: [], chrono: [[0, 150]] }, decoder), true);
});

test('la 3D suit la vidéo malgré les pauses du chrono', () => {
  const p = [[44, 1], [130, 0.5]];
  assert.equal(tempsDeJeu(30, p), 30);
  assert.equal(tempsDeJeu(44.6, p), 44);
  assert.equal(tempsDeJeu(100, p), 99);
  assert.equal(tempsDeJeu(150, p), 148.5);
  assert.equal(tempsDeJeu(150), 150);
});

test('temps de jeu et temps réel se correspondent', () => {
  const p = [[44, 1], [130, 0.5]];
  for (const t of [0, 20, 60, 129, 131, 200]) assert.equal(tempsDeJeu(tempsReel(t, p), p), t);
});
