import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const vraies = new Function(`${readFileSync(new URL('../ui/rangs.js', import.meta.url), 'utf8')}; return { logoPlace, placeChampion, texteLegende };`)();
Object.assign(globalThis, { logoRang: (r) => `[r${r}]`, nomRang: (r) => `Rang ${r}`, icone: (o) => `[${o}]`, logoPlace: vraies.logoPlace, texteLegende: vraies.texteLegende });
const { agentsHtml, historique, suiviHtml, tendance } = await import('../ui/suivi-jeu.js');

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

test('agents préférés : 2 par camp, tout à droite, attente et absence', () => {
  assert.ok(agentsHtml(undefined, 'att').includes('…') && agentsHtml(null, 'att').includes('–') && agentsHtml({ att: [], def: [] }, 'def').includes('–'));
  const j = { pseudo: 'J', profil: 'P', equipe: 0, operateur: 'Ash' }, a = (nom, manches) => ({ nom, manches, kd: 1.234 });
  const html = suiviHtml({ joueurs: [j], moi: 'autre', monEquipe: 0, mode: 'flex', stats: { J: x(44, 90, 100) }, saisons: {}, ubiOk: true, choisi: 'J', agents: { p: { att: [a('Twitch', 47), a('Ash', 12), a('Iana', 3)], def: [a('Doc', 40)] } } });
  assert.ok(/\[Doc\]<\/span><span class="sj-agents">\[Twitch\]\[Ash\]<\/span><\/div>/.test(html));
});

test('fiche : toutes les saisons, avec rang et pic', () => {
  const j = { pseudo: 'J', profil: 'P', equipe: 0, operateur: 'Ash' };
  const html = suiviHtml({ joueurs: [j], moi: 'autre', monEquipe: 0, mode: 'flex', stats: { J: x(44, 90, 100) }, saisons: { p: Array.from({ length: 12 }, (_, i) => x(43 - i, 80, 100, { rang: 15 })) }, ubiOk: true, choisi: 'J', armes: { J: [{ operateur: 'Ash', arme: 'R4-C', fois: 1, kills: 1, degats: 50 }] } });
  assert.equal(html.match(/class="sj-ligne"/g).length, 13);
  assert.ok(html.includes('rangs/r2/15.webp') && html.includes('rangs/r3/22.webp'));
});

test('Champion : une place seulement là où le jeu en donne une', () => {
  const p = (saison, rang, place = 786) => vraies.placeChampion({ rang, place }, saison);
  // Ranked 3.0 : Champion 1 seulement
  assert.deepEqual([p(44, 40), p(44, 39), p(42, 38), p(44, 40, 0)], [786, 0, 0, 0]);
  // Avant : tout Champion
  assert.deepEqual([p(28, 36), p(41, 36), p(41, 35), p(17, 25)], [786, 786, 0, 786]);
  // Écrite dans le logo
  assert.ok(vraies.logoPlace({ rang: 36, place: 786 }, 28, 46).includes('>786</b>'));
  assert.ok(vraies.logoPlace({ rang: 40, place: 62 }, 44, 46).includes('>62</b>'));
  assert.ok(!vraies.logoPlace({ rang: 38, place: 62 }, 44, 46).includes('62'));
});

test('Champion : sa place dans le classement joué, et dans les anciennes saisons sans rang', () => {
  const j = { pseudo: 'J', profil: 'P', equipe: 0, operateur: 'Ash' };
  const duo = { rang: 40, points: 5100, place: 62, pic_saison: 40, kills: 30, morts: 10, victoires: 5, defaites: 1, abandons: 0 };
  const vue = (mode, gardees = []) => suiviHtml({ joueurs: [j], moi: 'J', monEquipe: 0, mode, stats: { J: x(44, 90, 100, { rang: 31, solo_duo: duo }) }, saisons: { p: gardees }, ubiOk: true });
  assert.equal(vue('solo_duo').match(/>62<\/b>/g).length, 3);
  assert.ok(!vue('flex').includes('>62</b>'));
  const vieille = vue('flex', [x(17, 0, 0, { rang: 0, place: 32, pic_saison: 0, victoires: 0, defaites: 0 }), x(10, 0, 0, { rang: 0, pic_saison: 0, victoires: 0, defaites: 0 })]);
  assert.ok(vieille.includes('>32</b>') && vieille.includes('ancien/25.webp'));
  assert.equal(vieille.match(/class="sj-ligne"/g).length, 2);
});

test('Légende : à part, avec ou sans place connue', () => {
  const j = { pseudo: 'J', profil: 'P', equipe: 0, operateur: 'Ash' };
  const l = (place) => ({ rang: 40, points: 5440, place, pic_saison: 40, kills: 710, morts: 507, victoires: 43, defaites: 25, abandons: 0 });
  const html = suiviHtml({ joueurs: [j], moi: 'J', monEquipe: 0, mode: 'flex', stats: { J: x(44, 90, 100, { rang: 40, place: 62, legende: l(12) }) }, saisons: { p: [x(43, 90, 100, { legende: l(0) })] }, ubiOk: true });
  assert.equal(html.match(/Légende #12/g).length, 3);
  assert.equal(html.match(/class="sj-ligne sous"/g).length, 2);
  assert.ok(html.includes('1.40') && html.includes('5440 points'));
});

test('niveau moyen d’une équipe : 3 joueurs connus au moins, petites saisons ignorées', async () => {
  const { niveau } = await import('../ui/suivi-jeu.js');
  const h = (kd, rang, n = 20, saison = 44) => [{ saison, kd, c: { rang, victoires: n, defaites: 0, abandons: 0 } }];
  assert.equal(niveau([h(1, 20), h(2, 22), []]), null);
  assert.deepEqual(niveau([h(1, 20), h(2, 22), h(1.5, 24), []]), { kd: 1.5, joueurs: 3, rang: 22 });
  assert.deepEqual(niveau([h(1, 20), h(2, 0), h(1.5, 0), h(9, 0, 2)]), { kd: 1.5, joueurs: 3, rang: 0 });
  // Rang d'avant la saison 28 : une autre échelle, jamais mélangée
  assert.equal(niveau([h(1, 20), h(1, 20), h(1, 20, 20, 25)]).rang, 0);
});
