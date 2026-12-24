import test from 'node:test';
import assert from 'node:assert/strict';
import { creerFinesse } from '../ui/finesse.js';
const jouer = (f, n, cout) => { for (let i = 0; i < n; i++) f.mesurer(cout(f.k)); return +f.k.toFixed(2); };

test('fluide : rien ne change, même après une longue pause', () => {
  const f = creerFinesse();
  assert.equal(jouer(f, 200, () => 16.7), 1);
  assert.equal(jouer(f, 200, () => 900), 1);
});
test('carte graphique lente : moins fin, jusqu\'à redevenir fluide, puis stable', () => {
  const f = creerFinesse();
  assert.equal(jouer(f, 400, (k) => 34 * k * k), 0.8);
  assert.equal(jouer(f, 400, (k) => 34 * k * k), 0.8);
  assert.equal(jouer(creerFinesse(), 800, (k) => 120 * k * k), 0.6);
});
test('si la finesse n\'y change rien, l\'image reste nette', () => assert.equal(jouer(creerFinesse(), 400, () => 33), 1));
