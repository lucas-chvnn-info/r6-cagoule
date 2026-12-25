import test from 'node:test';
import assert from 'node:assert/strict';
import { clipsDe, duMode, pointsDuMode, bilanDe, classement, comparer, courbePoints, dansPeriode, fiche, manchesJouees, parMoment, progression, records, series, joueEn, calendrier, rivaux, face, prochainRang, nomSite, parSite } from '../ui/tracker.js';

const p = (quand, nous, eux, kills = 5, morts = 5, plus = {}) => ({ partie: quand, date_ms: new Date(quand).getTime(), map: 'Bank', resultat: { manches: nous + eux, nous, eux, kills, morts, degats: kills * 100, ...plus } });
const jours = (n, f) => Array.from({ length: n }, (_, i) => f(`2026-12-${String(i + 1).padStart(2, '0')}T20:00`, i));

test('progression : fenêtre glissante, dans l\'ordre du temps, sans les parties au score seul', () => {
  const l = progression([...jours(12, (d, i) => p(d, 4, 1, i < 6 ? 5 : 10)), p('2026-12-20T20:00', 4, 1, 0, 0, { partiel: true })].reverse(), 5);
  assert.equal(l.length, 8);
  assert.equal(l[0].kd, 1);
  assert.equal(l.at(-1).kd, 2);
  assert.equal(l.at(-1).victoires, 1);
});
test('points : seulement la dernière saison', () => {
  const x = courbePoints([{ ms: 1, saison: 42, points: 4000 }, { ms: 2, saison: 43, points: 3000 }, { ms: 3, saison: 43, points: 3120 }, { ms: 4, saison: 43, points: 3080 }]);
  assert.deepEqual([x.saison, x.points.length, x.ecart, x.haut, x.bas], [43, 3, 80, 3120, 3000]);
  assert.equal(courbePoints([]), null);
});
test('séries : en cours et records ; une égalité ne coupe rien', () => {
  const l = [[4, 1], [4, 2], [3, 3], [4, 0], [1, 4], [2, 4]].map(([a, b], i) => p(`2026-12-0${i + 1}T20:00`, a, b));
  assert.deepEqual(series(l), { courante: -2, victoires: 3, defaites: 2 });
  assert.deepEqual(series([]), { courante: 0, victoires: 0, defaites: 0 });
});
test('records : une partie écourtée ne compte pas', () => {
  const r = records([p('2026-12-01T20:00', 4, 1, 9, 3), p('2026-12-02T20:00', 1, 0, 3, 0), p('2026-12-03T20:00', 4, 3, 12, 8)]);
  assert.deepEqual([r.kills.resultat.kills, r.kd.resultat.kills], [12, 9]);
  assert.equal(records([]), null);
});
test('moments : 1 h du matin, c\'est la nuit', () => {
  assert.deepEqual(parMoment([p('2026-12-01T01:00', 4, 1), p('2026-12-01T23:30', 1, 4), p('2026-12-01T19:00', 4, 1)]), [{ nom: 'Soir', jouees: 1, gagnees: 1 }, { nom: 'Nuit', jouees: 2, gagnees: 1 }]);
});
test('fiche : camps, opérateurs d\'une map et manches sans issue', () => {
  const x = p('2026-12-01T20:00', 4, 1);
  x.resultat.detail = [{ op: 'Ash', kills: 2, mort: false, gagnee: true, attaque: true }, { op: 'Ash', kills: 0, mort: true, gagnee: null, attaque: true }, { op: 'Mute', kills: 1, mort: true, gagnee: false, attaque: false }];
  const f = fiche(manchesJouees([x]), 'map', 'Bank');
  assert.deepEqual([f.total.manches, f.total.connues, f.total.gagnees, f.total.multi], [3, 2, 1, 1]);
  assert.deepEqual([f.attaque.manches, f.defense.manches], [2, 1]);
  assert.deepEqual(f.avec.map((o) => [o.nom, o.manches]), [['Ash', 2], ['Mute', 1]]);
});
test('période : 7 jours, 30 jours et tout', () => {
  const l = [p('2026-12-20T20:00', 4, 1), p('2026-12-10T20:00', 4, 1), p('2026-10-01T20:00', 4, 1)], m = new Date('2026-12-22T20:00').getTime();
  assert.deepEqual([dansPeriode(l, '7', m).length, dansPeriode(l, '30', m).length, dansPeriode(l, '', m).length], [1, 2, 3]);
});
test('bilan : mêmes règles que le moteur', () => {
  const a = p('2026-12-01T20:00', 4, 1, 6, 3, { operateurs: ['Ash', 'Mute'], detail: [{ op: 'Ash', kills: 2, mort: false, gagnee: true, attaque: true }, { op: 'Mute', kills: 1, mort: true, gagnee: false, attaque: false }] });
  const b = p('2026-12-02T20:00', 2, 4, 0, 0, { partiel: true, operateurs: [] }), c = p('2026-12-03T20:00', 3, 3, 4, 4, { operateurs: ['Ash'] });
  const x = bilanDe([c, b, a]);
  assert.deepEqual(x.maps, [{ nom: 'Bank', jouees: 3, connues: 2, gagnees: 1, kills: 10, morts: 7, manches: 3 }]);
  assert.deepEqual(x.operateurs[0], { nom: 'Ash', jouees: 2, connues: 1, gagnees: 1, kills: 2, morts: 0, manches: 1 });
  assert.deepEqual([x.forme, x.parties, x.attaque.gagnees, x.defense.connues], [[true, false], 3, 1, 1]);
});
const st = (points, kills, morts, plus = {}) => ({ rang: points ? 20 : 0, points, kills, morts, victoires: 6, defaites: 4, abandons: 0, classe: true, ...plus });
test('classement : par points, non classé à la fin, sans stats absent', () => {
  const l = classement([{ pseudo: 'a', stats: st(0, 50, 10) }, { pseudo: 'b', stats: st(3000, 10, 10) }, { pseudo: 'c', stats: st(3200, 5, 10) }, { pseudo: 'd', stats: null }]);
  assert.deepEqual(l.map((x) => x.pseudo), ['c', 'b', 'a']);
});
test('comparaison : le meilleur, l\'égalité, et pas de points sans classement', () => {
  const l = comparer(st(3000, 20, 10), st(3100, 10, 10));
  assert.deepEqual(l.map((x) => [x.nom, x.mieux]), [['Points', 'lui'], ['KD', 'toi'], ['Victoires', ''], ['Kills par partie', 'toi']]);
  assert.equal(comparer(st(0, 1, 1), st(3000, 1, 1))[0].nom, 'KD');
  assert.deepEqual(comparer(null, st(1, 1, 1)), []);
});

test('opérateurs par camp : un camp inconnu ne compte pas', () => {
  const c = joueEn([{ op: 'Ash', attaque: true }, { op: 'Doc', attaque: false }, { op: 'Mute', attaque: null }, { op: null, attaque: true }]);
  assert.deepEqual([[...c.attaque], [...c.defense]], [['Ash'], ['Doc']]);
});

test('rivaux : adversaires recroisés seulement, dernier pseudo connu, noms cachés ignorés', () => {
  const p = (date_ms, nous, eux, ...joueurs) => ({ date_ms, resultat: { nous, eux }, joueurs }), x = (profil, pseudo, avec = false) => ({ profil, pseudo, avec });
  const l = rivaux([p(3, 4, 1, x('a', 'Neuf'), x('b', 'B')), p(1, 1, 4, x('a', 'Vieux'), x('pseudo:z', 'Z')), p(2, 4, 2, x('a', 'Vieux'), x('c', 'C', true)), p(4, 3, 3, x('pseudo:z', 'Z'), x('pseudo:z', 'Z'))]);
  assert.deepEqual(l, [{ profil: 'a', pseudo: 'Neuf', parties: 3, jouees: 3, gagnees: 2 }]);
});

test('calendrier : semaines du lundi au dimanche, jours à venir marqués', () => {
  const m = new Date(2026, 11, 23, 15), p = (j, h, nous, eux) => ({ date_ms: new Date(2026, 11, j, h).getTime(), resultat: { nous, eux } });
  const c = calendrier([p(21, 0, 4, 1), p(21, 23, 1, 4), p(20, 23, 4, 0), p(1, 12, 4, 0)], 2, m);
  assert.deepEqual([c.length, c[0][0].date.getDate(), c[1][0].date.getDate()], [2, 14, 21]);
  assert.deepEqual([c[1][0].jouees, c[1][0].gagnees, c[0][6].jouees, c[1][1].jouees], [2, 1, 1, 0]);
  assert.deepEqual([c[1][2].futur, c[1][3].futur], [false, true]);
});

test('prochain rang : points manquants, victoires estimées sur les gains habituels', () => {
  const p = (points, saison = 43, rang = 21) => ({ points, saison, rang });
  // Gains 20, 25, 30 ; la perte, le saut de 90 (plusieurs parties) et le changement de saison ne comptent pas
  assert.deepEqual(prochainRang([p(2000, 42), p(3000), p(3020), p(3000), p(3025), p(3055), p(3145)]), { rang: 22, reste: 55, victoires: 3 });
  assert.deepEqual(prochainRang([p(3100)]), { rang: 22, reste: 100, victoires: null });
  assert.equal(prochainRang([p(4600, 43, 36)]), null);
  assert.equal(prochainRang([p(0, 43, 0)]), null);
  assert.equal(prochainRang([]), null);
});

test('face à un joueur : ensemble et contre, sans tenir compte de la casse du profil', () => {
  const x = (avec, nous, eux) => ({ joueurs: [{ profil: 'abc', avec }], resultat: nous == null ? null : { nous, eux } });
  assert.deepEqual(face([x(true, 4, 1), x(true, 1, 4), x(false, 4, 2), x(false, null), { joueurs: [] }], 'ABC'), { avec: { parties: 2, jouees: 2, gagnees: 1 }, contre: { parties: 2, jouees: 1, gagnees: 1 } });
});

test('classement : parties et points de la flex et du solo/duo séparés', () => {
  const l = [{ mode: 'flex' }, { mode: 'solo_duo' }, { mode: 'classee' }, {}];
  assert.deepEqual([duMode(l, '').length, duMode(l, 'flex').length, duMode(l, 'solo_duo').length], [4, 1, 1]);
  const pts = [{ points: 1 }, { points: 2, solo: true }];
  assert.deepEqual([pointsDuMode(pts, '')[0].points, pointsDuMode(pts, 'solo_duo')[0].points], [1, 2]);
});

test('clips d\'une partie : dans son créneau, avant la suivante, et sur la même map', () => {
  const min = 6e4, l = [{ date_ms: 100 * min, map: 'Bank' }, { date_ms: 130 * min, map: 'Villa' }], c = (m, nom, jeu = 'Rainbow Six Siege') => ({ date: m * 60, nom, jeu });
  const clips = [c(120, '3K · Ash · Bank'), c(98, 'Ma main'), c(110, '4K · Ash · Villa'), c(129, '2K · Ash · Bank'), c(105, 'Autre', 'Rocket League'), c(140, '3K · Doc · Villa')];
  assert.deepEqual(clipsDe(l[0], l, clips).map((x) => x.nom), ['Ma main', '3K · Ash · Bank']);
  assert.deepEqual(clipsDe(l[1], l, clips).map((x) => x.nom), ['3K · Doc · Villa']);
  assert.deepEqual(clipsDe({ date_ms: 500 * min }, l, clips), []);
});

test('flex et solo/duo côte à côte : seulement si tu as joué les deux', async () => {
  const { parClassement } = await import('../ui/tracker.js');
  const p = (mode, nous, eux, kills, morts, partiel = false) => ({ mode, date_ms: 1, resultat: { nous, eux, kills, morts, manches: nous + eux, partiel } });
  const l = [p('flex', 4, 1, 5, 5), p('flex', 2, 4, 6, 6, true), p('solo_duo', 4, 2, 9, 3), p('rapide', 4, 0, 20, 1)];
  assert.deepEqual(parClassement(l), { flex: { parties: 2, victoires: 0.5, kd: 1, kills: 1 }, solo_duo: { parties: 1, victoires: 1, kd: 3, kills: 1.5 } });
  assert.equal(parClassement(l.slice(0, 2)), null);
});
test('classement des potes en solo/duo : non classé sans ce rang, jamais celui de la flex', async () => {
  const { classement } = await import('../ui/tracker.js');
  const st = (points, duo) => ({ rang: 20, points, classe: true, kills: 10, morts: 10, victoires: 1, defaites: 1, abandons: 0, solo_duo: duo });
  const l = classement([{ pseudo: 'a', stats: st(4000, null) }, { pseudo: 'b', stats: st(1000, { rang: 22, points: 3100, kills: 6, morts: 3, victoires: 2, defaites: 0, abandons: 0 }) }], 'solo_duo');
  assert.deepEqual(l.map((j) => [j.pseudo, j.points, j.kd]), [['b', 3100, 2], ['a', 0, 0]]);
});

test('dégâts et soins : seulement les manches où ils sont notés', async () => {
  const { total } = await import('../ui/tracker.js');
  const t = total([{ kills: 1, mort: true, degats: 120, soins: 60 }, { kills: 0, mort: true, degats: 0 }, { kills: 2, mort: false }]);
  assert.deepEqual([t.manches, t.suivies, t.degats, t.soins], [3, 2, 120, 60]);
});

test('points par partie : seulement quand une seule partie explique le changement', async () => {
  const { gains } = await import('../ui/tracker.js');
  const min = 6e4, p = (partie, debut, nous, eux, mode = 'flex') => ({ partie, mode, date_ms: debut * min, resultat: { nous, eux } });
  const x = (ms, points, solo = false) => ({ ms: ms * min, saison: 43, points, solo });
  const parties = [p('a', 10, 4, 0), p('duo', 12, 0, 4, 'solo_duo'), p('b', 40, 1, 4), p('c', 70, 4, 2), p('d', 100, 4, 1), p('e', 130, 4, 3), p('f', 170, 4, 1)];
  // a : relevé au début de b, avant sa fin ; b ; c et d ensemble : rien ; e : signe contraire, rien
  const g = gains(parties, [x(0, 3000), x(42, 3025), x(69, 3005), x(120, 3050), x(160, 3030), x(5, 2000, true), x(60, 1980, true)]);
  assert.deepEqual([...g].sort(), [['a', 25], ['b', -20], ['duo', -20]]);
});
test('points par partie : un mode incertain au milieu, ou une autre saison, et rien n\'est dit', async () => {
  const { gains } = await import('../ui/tracker.js');
  const a = { partie: 'a', mode: 'flex', date_ms: 10, resultat: { nous: 1, eux: 0 } }, b = { partie: 'b', mode: 'classee', date_ms: 20, resultat: { nous: 1, eux: 0 } };
  assert.equal(gains([a, b], [{ ms: 0, saison: 1, points: 1 }, { ms: 30, saison: 1, points: 9 }]).size, 0);
  assert.equal(gains([a], [{ ms: 0, saison: 1, points: 1 }, { ms: 30, saison: 2, points: 9 }]).size, 0);
});

test('points de la session : un total seulement si chaque partie du classement est connue', async () => {
  const { pointsSession } = await import('../ui/tracker.js');
  const l = [{ partie: 'a', mode: 'flex' }, { partie: 'b', mode: 'flex' }, { partie: 'c', mode: 'solo_duo' }, { partie: 'd', mode: 'rapide' }];
  assert.deepEqual(pointsSession(l, new Map([['a', 20], ['b', -25], ['c', 30]])), [{ mode: 'flex', points: -5 }, { mode: 'solo_duo', points: 30 }]);
  assert.deepEqual(pointsSession(l, new Map([['a', 20], ['c', 30]])), [{ mode: 'solo_duo', points: 30 }]);
});

test('contre leurs opérateurs : duels regroupés, trop peu ignorés, opérateur inconnu ignoré', async () => {
  const { contreOperateurs } = await import('../ui/tracker.js');
  const l = (op, kill, n) => Array.from({ length: n }, () => ({ op, kill }));
  const m = [{ lieux: [...l('Doc', true, 3), ...l('Ash', false, 2)] }, { lieux: [...l('Doc', false, 1), ...l(undefined, false, 9)] }, {}];
  assert.deepEqual(contreOperateurs(m), [{ nom: 'Doc', kills: 3, morts: 1, n: 4, taux: 0.75 }]);
});

test('résultats par site de bombe', () => {
  assert.deepEqual([nomSite('1F Kitchen<br/>1F Cafeteria'), nomSite('B1 Kayaks<br/>B1 Supply Room'), nomSite('B Lab<br/>B Lab Support'), nomSite('1F Bar<br/>2F Office')],
    [{ etage: '1F', nom: 'Kitchen · Cafeteria' }, { etage: 'B1', nom: 'Kayaks · Supply Room' }, { etage: 'B', nom: 'Lab · Lab Support' }, { etage: '', nom: '1F Bar · 2F Office' }]);
  const m = (site, attaque, gagnee, map = 'Bank') => ({ site, attaque, map, faits: { gagnee } }), A = '1F Bar<br/>1F Hall', C = 'B Lab<br/>B Tank';
  const l = parSite([m(A, true, true), m(C, false, true), m(C, false, false), m(C, true, false), m(null, true, true), m(A, null, true), m(A, true, null), m(A, true, true, 'Lair')], 'Bank');
  assert.deepEqual(l.map((x) => [x.nom, x.defense, x.attaque]), [['Lab · Tank', { n: 2, gagnees: 1 }, { n: 1, gagnees: 0 }], ['Bar · Hall', { n: 0, gagnees: 0 }, { n: 1, gagnees: 1 }]]);
});
