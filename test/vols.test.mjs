import test from 'node:test';
import assert from 'node:assert/strict';
import { heureBoum, lacher, placeVol, trainee } from '../ui/vols.js';
import { explosionsDe, fumeesDe } from '../ui/explosions.js';

const vol = [1000, 0, 0, 100, 1100, 200, 0, 300, 1200, 400, 0, 0];
test('vol : place entre deux points, rien avant ni après', () => {
  assert.equal(placeVol(vol, 9.9), null);
  assert.equal(placeVol(vol, 12), null);
  assert.equal(placeVol([], 10), null);
  assert.equal(placeVol(undefined, 10), null);
  assert.deepEqual(placeVol(vol, 10.5), [1, 0, 2]);
  assert.deepEqual(placeVol(vol, 11), [2, 0, 3]);
  assert.equal(trainee(vol, 10.1).length, 3);
  assert.equal(trainee(vol, 13).length, 0);
});
test('explosion à l\'heure lue dans le replay, sinon au délai habituel', () => {
  assert.equal(heureBoum({ t: 10, boum: 13.2 }, 1), 13.2);
  assert.equal(heureBoum({ t: 10, boum: 40 }, 1), 11);
  assert.equal(heureBoum({ t: 10 }, 1), 11);
  const g = (nom, plus) => ({ nom, t: 10, fin: [10, 10, 10], ...plus });
  assert.deepEqual(explosionsDe([g('Grenade à fragmentation', { boum: 13.5 }), g('Grenade incapacitante', { t: 20 })]).map((x) => [x.t, x.genre]), [[13.5, undefined], [22.3, 'eclair']]);
  assert.equal(fumeesDe([g('Grenade fumigène', { boum: 13.2 })])[0].t, 13.2);
});

test('grenade gardée en main : l\'heure se compte depuis le lâcher', () => {
  // Tenue immobile de 10 à 30 s, puis lancée à 10 m/s
  const v = [1000, 0, 0, 100, 3000, 15, 0, 100, 3010, 115, 0, 120, 3020, 215, 0, 100];
  assert.equal(lacher(v), 30);
  assert.equal(lacher([1000, 0, 0, 0, 3000, 20, 0, 0]), null);
  assert.equal(lacher(undefined), null);
  assert.equal(heureBoum({ t: 10, vol: v, boum: 32.4 }, 1), 32.4);
  assert.equal(heureBoum({ t: 10, vol: v, boum: 45 }, 1), 31);
});
