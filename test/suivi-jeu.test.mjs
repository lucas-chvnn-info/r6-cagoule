import { test } from 'node:test';
import assert from 'node:assert/strict';
Object.assign(globalThis, { logoRang: (r) => `[r${r}]`, nomRang: (r) => `Rang ${r}`, topChampion: (p) => (p > 0 ? `Top ${p}` : ''), icone: (o) => `[${o}]` });
const { historique, suiviHtml, tendance } = await import('../ui/suivi-jeu.js');

const x = (saison, kills, morts, plus = {}) => ({ saison, rang: 20, points: 2500, pic_saison: 22, kills, morts, victoires: 6, defaites: 4, abandons: 0, classe: true, ...plus });

test('historique : la plus récente d’abord, dans le classement joué', () => {
  const duo = { rang: 10, points: 1500, pic_saison: 11, kills: 30, morts: 10, victoires: 5, defaites: 1, abandons: 0 };
  const h = historique(x(44, 100, 100, { solo_duo: duo }), [x(43, 120, 100), x(44, 50, 60)], 'solo_duo');
  assert.deepEqual(h.map((y) => [y.saison, y.kd]), [[44, 3], [43, 1.2]]);
  assert.equal(historique(x(44, 100, 100, { solo_duo: duo }), [], 'flex')[0].kd, 1);
});

test('évolution : dernière saison contre les précédentes, rien sans assez de parties', () => {
  const h = historique(null, [x(44, 150, 100), x(43, 100, 100), x(42, 100, 100)], 'flex');
  assert.ok(Math.abs(tendance(h) - 0.5) < 1e-9);
  assert.equal(tendance(h.slice(0, 1)), null);
});

test('vue complète : 10 joueurs, noms échappés, joueur sans stats', () => {
  const joueurs = Array.from({ length: 10 }, (_, i) => ({ pseudo: i === 9 ? '<b>x' : `J${i}`, profil: `P${i}`, equipe: i < 5 ? 0 : 1, operateur: 'Ash' }));
  const html = suiviHtml({ joueurs, moi: 'J0', monEquipe: 0, mode: 'flex', stats: { J0: x(44, 90, 100), J1: null }, saisons: { p0: [x(43, 80, 100)] }, ubiOk: true, choisi: null });
  assert.equal(html.match(/data-pseudo=/g).length, 10);
  assert.ok(!html.includes('<b>x') && html.includes('0.90') && html.includes('0.80') && html.includes('Toi'));
});

test('fiche : toutes les saisons, avec rang et pic', () => {
  const j = { pseudo: 'J', profil: 'P', equipe: 0, operateur: 'Ash' };
  const html = suiviHtml({ joueurs: [j], moi: 'autre', monEquipe: 0, mode: 'flex', stats: { J: x(44, 90, 100) }, saisons: { p: Array.from({ length: 12 }, (_, i) => x(43 - i, 80, 100, { rang: 15 })) }, ubiOk: true, choisi: 'J', armes: { J: [{ operateur: 'Ash', arme: 'R4-C', fois: 1, kills: 1, degats: 50 }] } });
  assert.equal(html.match(/class="sj-ligne"/g).length, 13);
  assert.ok(html.includes('Rang 15') && html.includes('Rang 22'));
});

test('Champion : sa place, dans le classement joué seulement', () => {
  const j = { pseudo: 'J', profil: 'P', equipe: 0, operateur: 'Ash' };
  const duo = { rang: 40, points: 5100, place: 0, pic_saison: 40, kills: 30, morts: 10, victoires: 5, defaites: 1, abandons: 0 };
  const vue = (mode) => suiviHtml({ joueurs: [j], moi: 'J', monEquipe: 0, mode, stats: { J: x(44, 90, 100, { rang: 38, place: 123, solo_duo: duo }) }, saisons: {}, ubiOk: true });
  assert.equal(vue('flex').match(/Top 123/g).length, 3);
  assert.ok(!vue('solo_duo').includes('Top'));
});
