import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { adoucir, contour, cotes, interieur, relief } from '../ui/carte3d.js';
import { AVEC_DECOR, decoder } from '../ui/vue3d.js';

const dossier = new URL('../ui/cartes/', import.meta.url);
const maps = readdirSync(dossier).filter((f) => f.endsWith('.json'));

test('maps 3D : images présentes, étages du bas vers le haut, un seul rez-de-chaussée', () => {
  assert.deepEqual([...AVEC_DECOR].sort(), maps.map((f) => f.replace('.json', '')).sort());
  for (const f of maps) {
    const m = JSON.parse(readFileSync(new URL(f, dossier)));
    assert.equal(m.v, 3, f);
    for (const img of [m.exterieur, ...m.niveaux.map((n) => n.img)]) assert.ok(existsSync(new URL(img, dossier)), `${f} : ${img}`);
    assert.ok(existsSync(new URL(f.replace('.json', '-mini.webp'), dossier)), `${f} : vignette`);
    assert.equal(m.niveaux.filter((n) => n.rdc).length, 1, f);
    m.niveaux.forEach((n, i) => i && assert.ok(n.z > m.niveaux[i - 1].z, f));
    assert.equal(m.terrain.z.length, m.terrain.l * m.terrain.h, f);
    assert.ok(m.zone.length === 4 && m.zone.every(Number.isFinite), f);
  }
});

test('maps 3D : un mur plein ne donne que ses quatre côtés, coins adoucis', () => {
  const l = 40, h = 30, m = new Uint8Array(l * h);
  for (let y = 5; y < 25; y++) for (let x = 5; x < 35; x++) m[y * l + x] = 1;
  const plein = cotes(contour(adoucir(m, l, h), l, h));
  assert.equal(plein.length % 24, 0);
  assert.ok(plein.length / 24 <= 4 + 4 * 4, `${plein.length / 24} faces`);
  assert.ok(Array.from(plein).every(Number.isFinite));
  assert.equal(cotes(contour(adoucir(new Uint8Array(l * h), l, h), l, h)).length, 0);
});

test('maps 3D : intérieur séparé du dehors, malgré une porte', () => {
  const l = 240, h = 240, m = new Uint8Array(l * h);
  for (let k = 40; k < 200; k++) for (let e = 0; e < 4; e++) { m[(40 + e) * l + k] = 1; m[(196 + e) * l + k] = 1; m[k * l + 40 + e] = 1; if (k < 100 || k > 115) m[k * l + 196 + e] = 1; }
  const f = interieur(m, l, h);
  assert.equal(f(120, 120), true);
  assert.equal(f(10, 120), false);
  assert.equal(f(235, 108), false);
  for (const nom of maps) { const p = JSON.parse(readFileSync(new URL(nom, dossier))); for (const n of p.niveaux) { const f = interieur(decoder(n.murs, p.l * p.h), p.l, p.h); let k = 0; for (let y = 0; y < p.h; y += 20) for (let x = 0; x < p.l; x += 20) k += f(x, y); assert.ok(k > 40, `${nom} ${n.z} : ${k}`); } }
});

test('maps 3D : le terrain passe par les hauteurs données', () => {
  const g = relief({ l: 2, h: 2, pas: 10, z: [0, 10, 20, 30] }, [0, 0, 10, 10]);
  const hauteurs = Array.from(g).filter((_, i) => i % 3 === 2);
  assert.equal(g.length % 9, 0);
  assert.ok(Math.min(...hauteurs) >= -0.001 && Math.max(...hauteurs) <= 3.001);
});

test('maps 3D : murs, murs cassables et fenêtres séparés, sans la légende d\'Ubisoft', () => {
  for (const f of maps) {
    const m = JSON.parse(readFileSync(new URL(f, dossier)));
    for (const n of m.niveaux) {
      const [murs, cassables, fenetres] = [n.murs, n.cassables, n.fenetres].map((t) => decoder(t, m.l * m.h));
      assert.ok(n.expo >= 1 && n.expo <= 1.75, `${f} : lumière ${n.expo}`);
      let plein = 0, double = 0, legende = 0;
      for (let i = 0; i < murs.length; i++) {
        const v = murs[i] + cassables[i] + fenetres[i];
        plein += v > 0; double += v > 1;
        if (v && i % m.l > m.l * 0.82 && i > m.l * m.h * 0.86) legende++;
      }
      assert.equal(double, 0, `${f} : cases en double`);
      assert.ok(plein / murs.length > 0.005 && plein / murs.length < 0.25, `${f} : ${plein / murs.length}`);
      assert.equal(legende, 0, `${f} : légende restée`);
    }
  }
});
test('maps 3D : chaque étage a sa zone, proche de celle du plan', () => {
  for (const f of readdirSync(dossier).filter((x) => x.endsWith('.json'))) {
    const c = JSON.parse(readFileSync(new URL(f, dossier)));
    c.niveaux.forEach((n, i) => {
      assert.equal(n.zone?.length, 4, `${f} étage ${i}`);
      const ech = c.zone[2] / n.zone[2];
      assert.ok(ech > 0.88 && ech < 1.12, `${f} étage ${i} : échelle ${ech}`);
      assert.ok(Math.abs(n.zone[2] / n.zone[3] - c.l / c.h) < 0.01, `${f} étage ${i} : proportions`);
      if (i) assert.ok(n.zone[2] < c.niveaux[i - 1].zone[2] * 1.03, `${f} : un étage plus haut paraît plus grand`);
    });
  }
});
