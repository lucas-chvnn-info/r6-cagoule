import test from 'node:test';
import assert from 'node:assert/strict';
import { nouveautesDepuis } from '../ui/nouveautes.js';

const T = { '1.10.0': [{ titre: 'd' }], '1.3.0': [{ titre: 'c' }], '1.2.0': [{ titre: 'a' }, { titre: 'b' }] };
const titres = (vue, v) => nouveautesDepuis(T, vue, v).map((e) => e.titre).join('');

test('versions sautées annoncées, la plus récente d\'abord', () => {
  assert.equal(titres('1.1.0', '1.3.0'), 'cab');
  assert.equal(titres('1.2.0', '1.10.0'), 'dc');
});
test('rien de déjà vu, rien du futur, seulement l\'actuelle si on ne sait pas', () => {
  assert.equal(titres('1.3.0', '1.3.0'), '');
  assert.equal(titres('1.1.0', '1.2.0'), 'ab');
  assert.equal(titres(null, '1.3.0'), 'c');
});
test('beaucoup de versions sautées : les corrections laissent la place aux nouveautés', () => {
  const n = (...l) => Object.fromEntries(l.map((v) => [v, [{ titre: v }]]));
  assert.deepEqual(nouveautesDepuis(n('1.1.0', '1.2.0', '1.3.0', '1.3.1', '1.4.0', '1.5.0', '1.5.1'), '1.0.0', '1.5.1').map((e) => e.titre), ['1.5.0', '1.4.0', '1.3.0', '1.2.0', '1.1.0']);
  assert.deepEqual(nouveautesDepuis(n('1.4.0', '1.5.0', '1.5.1'), '1.0.0', '1.5.1').map((e) => e.titre), ['1.5.1', '1.5.0', '1.4.0']);
});
