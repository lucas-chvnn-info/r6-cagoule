import test from 'node:test';
import assert from 'node:assert/strict';
import { conseilSession, conseils } from '../ui/coach.js';

const map = (nom, gagnees, connues) => ({ nom, gagnees, connues, jouees: connues });
const mort = (x, y) => ({ kill: false, moi: [x, y, 0], lui: null, headshot: false, t: 60 });

test('coach : rien sans données ou avec trop peu de parties', () => {
  assert.deepEqual(conseils(null), []);
  assert.deepEqual(conseils({ maps: [map('Bank', 0, 3), map('Villa', 3, 3), map('Lair', 0, 4)], operateurs: [] }, [{ map: 'Bank', attaque: true, lieux: [mort(0, 0), mort(1, 1)] }]), []);
});

test('coach : map à bannir, map à garder, piège, camp faible', () => {
  const l = conseils(
    { maps: [map('Bank', 2, 14), map('Villa', 12, 15), map('Lair', 8, 16)], operateurs: [], attaque: { connues: 40, gagnees: 16 }, defense: { connues: 40, gagnees: 24 } },
    [{ map: 'Lair', attaque: true, lieux: [mort(100, 100), mort(110, 104)] }, { map: 'Lair', attaque: true, lieux: [mort(105, 95), mort(900, 900)] }]
  );
  assert.deepEqual(l.map((c) => c.titre), ['Bannis Bank', 'Garde Villa', "Change d'endroit sur Lair", "Travaille l'attaque"]);
  assert.equal(l[2].detail, '3 morts au même endroit en attaque');
});

test('coach : opérateur rentable seulement s\'il se détache', () => {
  const op = (nom, kills, morts, manches) => ({ nom, kills, morts, manches });
  assert.equal(conseils({ maps: [], operateurs: [op('Ash', 30, 12, 20), op('Doc', 10, 12, 15), op('Mute', 11, 12, 15)] })[0].titre, 'Prends Ash plus souvent');
  assert.deepEqual(conseils({ maps: [], operateurs: [op('Ash', 12, 12, 20), op('Doc', 12, 12, 15), op('Mute', 12, 12, 15)] }), []);
});

const H = 36e5, soir = (jour, suite) => [...suite].map((c, i) => ({ date_ms: jour * 24 * H + i * H, resultat: { nous: c === 'v' ? 4 : 1, eux: c === 'v' ? 1 : 4 } }));
const soirs = (n, suite) => Array.from({ length: n }, (_, i) => soir(i + 1, suite)).flat();

test('coach : pause après deux défaites, seulement si ça se voit vraiment', () => {
  const c = conseilSession(soirs(5, 'vvddddv'.slice(0, 6)));
  assert.equal(c.titre, 'Fais une pause après 2 défaites');
  assert.equal(c.detail, '0 % de victoires ensuite, contre 50 % sinon');
  // Trop peu de parties, ou aucune différence
  assert.equal(conseilSession(soirs(2, 'vvdddd')), null);
  assert.equal(conseilSession(soirs(8, 'ddvddv')), null);
  assert.equal(conseilSession([]), null);
});

test('coach : une nouvelle session remet les défaites à zéro', () => {
  // Deux défaites le soir, victoire le lendemain : jamais « après deux défaites »
  assert.equal(conseilSession(soirs(20, 'vdd')), null);
});

test('coach : session trop longue', () => {
  const c = conseilSession(soirs(6, 'vvvvdvd'));
  assert.equal(c.titre, 'Arrête-toi après 4 parties');
  assert.equal(conseils(null, [], soirs(6, 'vvvvdvd'))[0].genre, 'pause');
});

test('coach : opérateur adverse à craindre, seulement avec assez de duels perdus', async () => {
  const { conseils } = await import('../ui/coach.js');
  const m = (kills, morts) => [{ map: 'Bank', lieux: [...Array(kills).fill({ kill: true, op: 'Mute', moi: [0, 0, 0] }), ...Array.from({ length: morts }, (_, i) => ({ kill: false, op: 'Mute', moi: [i * 900, i * 900, 0] }))] }];
  assert.deepEqual(conseils(null, m(1, 6)).filter((c) => c.genre === 'duel').map((c) => [c.titre, c.detail]), [['Méfie-toi de Mute', '1 kill pour 6 morts']]);
  assert.equal(conseils(null, m(3, 5)).some((c) => c.genre === 'duel'), false);
});

test('site à défendre ou à éviter, seulement si l\'écart est net', () => {
  const m = (map, site, n, gagnees, attaque = false) => Array.from({ length: n }, (_, i) => ({ map, site, attaque, lieux: [], faits: { gagnee: i < gagnees } }));
  const autres = [...m('Bank', '1F A<br/>1F B', 10, 5), ...m('Lair', '1F C<br/>1F D', 10, 5)];
  assert.deepEqual(conseils(null, autres), []);
  assert.deepEqual(conseils(null, [...autres, ...m('Oregon', 'B Laundry Room<br/>B Supply Room', 8, 0)]).map((c) => [c.genre, c.titre, c.detail, c.map]), [['site', 'Évite Laundry Room', 'Oregon : 0 défense gagnée sur 8', 'Oregon']]);
  assert.equal(conseils(null, [...autres, ...m('Villa', '2F X<br/>2F Y', 8, 8)])[0].titre, 'Défends X');
  // En attaque on ne choisit pas le site, et quatre manches ne disent rien
  assert.deepEqual(conseils(null, [...autres, ...m('Oregon', '1F E<br/>1F F', 9, 0, true), ...m('Villa', '2F X<br/>2F Y', 4, 0)]), []);
});
