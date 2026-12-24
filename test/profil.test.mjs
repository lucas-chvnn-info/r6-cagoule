import test from 'node:test';
import assert from 'node:assert/strict';
import { choisir, codeSaison, nomSaison, profilHtml, saisonEnCours, saisonsDe } from '../ui/profil.js';

const x = (saison, victoires, plus = {}) => ({ saison, rang: 25, points: 3436, pic_saison: 28, kills: 40, morts: 50, victoires, defaites: 10, abandons: 0, classe: true, ...plus });
globalThis.logoRang = () => '';
globalThis.logoPlace = () => '';
globalThis.texteLegende = (l) => (l ? `Légende ${l.place}` : '');
globalThis.nomRang = (id) => `rang ${id}`;

test('noms et codes des saisons', () => {
  assert.equal(codeSaison(44), 'Y11S4');
  assert.equal(nomSaison(44), 'Vital Signal');
  assert.equal(nomSaison(43), 'Split Fire');
  assert.equal(nomSaison(33), 'Deadly Omen');
  assert.equal(nomSaison(45), 'Y12S1');
  assert.equal(nomSaison(45, 'Nouvelle'), 'Nouvelle');
});
test('saison en cours : celle de l’app ou la plus récente vue', () => {
  assert.equal(saisonEnCours([x(43, 1)], Date.UTC(2026, 11, 23)), 44);
  assert.equal(saisonEnCours([x(43, 1)], Date.UTC(2026, 10, 1)), 43);
  assert.equal(saisonEnCours([x(45, 1)], Date.UTC(2027, 3, 1)), 45);
});
test('la photo la plus avancée d’une saison gagne, sans perdre le solo/duo', () => {
  const l = saisonsDe(x(44, 40), [x(43, 185), x(44, 12, { solo_duo: { rang: 29, victoires: 1, defaites: 0, abandons: 0 } }), x(43, 204, { details: { clutchs: 3 } })]);
  assert.deepEqual(l.map((s) => [s.saison, s.victoires]), [[44, 40], [43, 204]]);
  assert.equal(l[0].solo_duo.rang, 29);
});
test('choix du classement et de la saison', () => {
  const duo = { rang: 29, points: 3841, pic_saison: 30, kills: 1, morts: 1, victoires: 31, defaites: 38, abandons: 0 };
  const l = [x(44, 90, { solo_duo: duo }), x(43, 5)];
  assert.equal(choisir(l).file, 'flex');
  assert.equal(choisir(l, { file: 'solo_duo' }).chiffres, duo);
  assert.deepEqual([choisir(l, { saison: 43, file: 'solo_duo' }).x.saison, choisir(l, { saison: 43, file: 'solo_duo' }).file], [43, 'flex']);
  assert.equal(choisir([]).x, null);
  const h = profilHtml({ pseudo: 'a', sousTitre: '', liste: [l[1]], choix: {}, enCours: 44, echapper: (t) => t });
  assert.match(h, /Pas encore de stats en Vital Signal : voici Split Fire/);
});
