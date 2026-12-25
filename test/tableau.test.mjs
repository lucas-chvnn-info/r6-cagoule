import test from 'node:test';
import assert from 'node:assert/strict';
import { COULEURS, coupFatal, duel, empreinte, favori, forme, groupesDe, leursArrivees, leursOperateurs, menace, petitCompte, phraseMort, premiersKills, prochaine, rangPour, resultat, sesArmes, sesManches, tesMeilleurs, toiSur, sitesAChoisir, sitesExclus, siteProbable } from '../ui/tableau-calculs.js';

const m = (manche, attaque, nous, eux, ops = []) => ({ mode: 'flex', manche, attaque, nous, eux, moi: 'moi', joueurs: [{ pseudo: 'moi', equipe: 1, operateur: 'Ash' }, ...ops.map((operateur, i) => ({ pseudo: 'e' + i, equipe: 0, operateur }))] });

test('manche suivante : trois par camp, puis alternance en prolongation', () => {
  assert.deepEqual(prochaine([m(1, true, 1, 0)]), { manche: 2, attaque: true });
  assert.deepEqual(prochaine([m(3, true, 2, 1)]), { manche: 4, attaque: false });
  assert.deepEqual(prochaine([m(5, false, 3, 2)]), { manche: 6, attaque: false });
  assert.deepEqual(prochaine([m(6, false, 3, 3)]), { manche: 7, attaque: null });
  assert.deepEqual(prochaine([m(7, false, 4, 3)]), { manche: 8, attaque: true });
  assert.deepEqual(prochaine([m(2, null, 1, 1)]), { manche: 3, attaque: null });
});
test('partie finie : plus de manche suivante', () => {
  assert.equal(prochaine([m(4, false, 4, 0)]), null);
  assert.equal(prochaine([m(9, true, 4, 5)]), null);
  assert.equal(prochaine([]), null);
});
test('leurs opérateurs : seulement le bon camp et la bonne équipe', () => {
  assert.deepEqual(leursOperateurs([m(1, true, 1, 0, ['Doc', 'Mute']), m(2, true, 2, 0, ['Doc', 'Azami']), m(4, false, 2, 2, ['Sledge'])], true), [{ nom: 'Doc', fois: 2 }, { nom: 'Azami', fois: 1 }, { nom: 'Mute', fois: 1 }]);
});
test('menace : seulement si un adversaire se détache', () => {
  const e = [{ pseudo: 'a' }, { pseudo: 'b' }];
  assert.deepEqual(menace(e, { a: { k: 6 }, b: { k: 4 } }), { pseudo: 'a', kills: 6 });
  assert.equal(menace(e, { a: { k: 6 }, b: { k: 5 } }), null);
  assert.equal(menace(e, { a: { k: 2 }, b: { k: 0 } }), null);
});
test('rang : celui du mode joué quand il est connu', () => {
  const s = { rang: 21, points: 3000, niveau: 9, solo_duo: { rang: 25, points: 3400 } };
  assert.deepEqual([rangPour(s, 'solo_duo').rang, rangPour(s, 'solo_duo').niveau, rangPour(s, 'flex').rang, rangPour({ rang: 3 }, 'solo_duo').rang, rangPour(null, 'flex')], [25, 9, 21, 3, null]);
  // La source donne le solo/duo, mais pas pour ce joueur : non classé là, son rang flex reste à part
  assert.deepEqual([rangPour({ rang: 3, points: 9 }, 'solo_duo', true).rang, rangPour({ rang: 3, points: 9 }, 'solo_duo', true).flex.rang, rangPour(s, 'solo_duo').flex.rang], [0, 3, 21]);
});

const partie = (nom, map, nous, eux, detail = []) => ({ partie: nom, map, date_ms: 1, resultat: { nous, eux, detail } }), d = (op, kills, mort, attaque = true) => ({ op, kills, mort, attaque });
test('toi sur la map : sans la partie en cours', () => {
  const l = [partie('a', 'Bank', 4, 1), partie('b', 'Bank', 2, 4), partie('c', 'Villa', 4, 0), partie('d', 'Bank', 3, 2)];
  assert.deepEqual(toiSur(l, 'Bank', 'd'), { gagnees: 1, perdues: 1 });
  assert.equal(toiSur(l, 'Lair', 'd'), null);
});
test('tes meilleurs opérateurs : bon camp, bonne map, au moins 3 manches', () => {
  const l = [partie('a', 'Bank', 4, 1, [d('Ash', 2, true), d('Ash', 2, true), d('Ash', 1, false), d('Ace', 0, true), d('Ace', 1, true), d('Ace', 0, true), d('Fuze', 5, false), d('Doc', 3, false, false)]), partie('b', 'Villa', 4, 1, [d('Fuze', 5, false), d('Fuze', 5, false)])];
  assert.deepEqual(tesMeilleurs(l, 'Bank', true), [{ nom: 'Ash', kd: 2.5, manches: 3 }]); // Ace, 0,33 de KD : jamais un conseil
  assert.deepEqual(tesMeilleurs([], 'Bank', true), []);
});

test('premiers kills : la plus ancienne mort de la manche, et la proie si elle se détache', () => {
  const joueurs = [{ pseudo: 'moi', equipe: 1 }, { pseudo: 'a', equipe: 0 }, { pseudo: 'b', equipe: 0 }], f = (...feed) => ({ moi: 'moi', joueurs, feed });
  assert.deepEqual(premiersKills([f([90, 'moi'], [40, 'a']), f([10, 'a']), f([5, 'moi'], [9, 'b']), f()]), { nous: 2, eux: 1, proie: { pseudo: 'a', fois: 2 } });
  assert.equal(premiersKills([f([1, 'a']), f([1, 'a']), f([1, 'b']), f([1, 'b'])]).proie, null);
  assert.deepEqual(premiersKills([]), { nous: 0, eux: 0, proie: null });
});

test('partie rapide ou mode inconnu : ni manche suivante ni résultat annoncés', () => {
  for (const mode of ['rapide', 'perso', null]) {
    assert.equal(prochaine([{ ...m(1, true, 1, 0), mode }]), null);
    assert.equal(resultat({ ...m(4, true, 4, 0), mode }), null);
  }
});
test('résultat : 4 manches, 5 après 3 – 3', () => {
  assert.equal(resultat(m(5, false, 4, 1)), true);
  assert.equal(resultat(m(7, false, 3, 4)), null);
  assert.equal(resultat(m(8, false, 3, 5)), false);
});
test('duel : seulement les coups entre toi et lui', () => {
  const coups = [{ tireur: 'moi', victime: 'e0', degats: 60 }, { tireur: 'moi', victime: 'e0', degats: 40, final: true }, { tireur: 'e0', victime: 'moi', degats: 70 }, { tireur: 'e1', victime: 'moi', degats: 30, final: true }, { tireur: null, victime: 'moi', degats: 9 }];
  assert.deepEqual(duel([{ ...m(1, true, 1, 0), coups }, m(2, true, 1, 1)], 'e0'), { kills: 1, morts: 0, donnes: 100, recus: 70 });
});
test('ses manches : gagnées de son côté, absent ignoré', () => {
  const a = { ...m(1, true, 1, 0, ['Doc']), gagnee: true }, b = m(2, true, 1, 1, []);
  Object.assign(a.joueurs[1], { kills: 2, mort: true, inflige: 150 });
  assert.deepEqual(sesManches([a, b], 'e0'), [{ manche: 1, operateur: 'Doc', kills: 2, mort: true, degats: 150, gagnee: false }]);
});
test('kills par manche : le compteur du jeu prime, sauf si une manche manque', () => {
  const x = (manche, kills, total) => ({ ...m(manche, true, 1, 0), joueurs: [{ pseudo: 'moi', equipe: 1, kills, ...(total != null && { partie: { kills: total } }) }] });
  assert.deepEqual(sesManches([x(1, 2, 2), x(2, 1, 2), x(3, 0, 1 + 2), x(5, 1, 6), x(6, 2), x(7, 1, 9)], 'moi').map((l) => l.kills), [2, 0, 1, 1, 2, 1]);
});
test('duel : mis à terre puis achevé, un seul kill, à celui du fil des kills', () => {
  const coups = [{ tireur: 'moi', victime: 'e0', degats: 90, final: true, certitude: 'feed' }, { tireur: 'ami', victime: 'e0', degats: 20, final: true, certitude: 'visée' }, { tireur: 'e0', victime: 'moi', degats: 80, final: true, certitude: 'visée' }, { tireur: 'e1', victime: 'moi', degats: 20, final: true, certitude: 'feed' }];
  assert.deepEqual(duel([{ ...m(1, true, 1, 0), coups }], 'e0'), { kills: 1, morts: 0, donnes: 90, recus: 80 });
});
test("empreinte : l'ordre des clés ne compte pas, celui des listes oui", () => {
  assert.equal(empreinte({ a: 1, b: { c: 2, d: null } }), empreinte({ b: { d: null, c: 2 }, a: 1 }));
  assert.notEqual(empreinte([1, 2]), empreinte([2, 1]));
  assert.notEqual(empreinte({ a: null }), empreinte({}));
});

test('début de partie : le KD de saison désigne un adversaire seulement s\'il se détache', () => {
  const e = ['a', 'b', 'c'].map((pseudo) => ({ pseudo })), st = (kills, morts) => ({ kills, morts });
  assert.equal(favori(e, { a: st(150, 100), b: st(120, 100), c: st(30, 2) }).pseudo, 'a');
  assert.equal(favori(e, { a: st(150, 100), b: st(140, 100) }), null);
  assert.equal(favori(e, { a: st(120, 100), b: null }), null);
  assert.equal(favori(e, {}), null);
});
test('petit compte : petit niveau, gros KD et assez de duels', () => {
  assert.equal(petitCompte({ niveau: 60, kills: 160, morts: 100 }), true);
  assert.equal(petitCompte({ niveau: 160, kills: 160, morts: 100 }), false);
  assert.equal(petitCompte({ niveau: 60, kills: 20, morts: 5 }), false);
  assert.equal(petitCompte({ niveau: 0, kills: 160, morts: 100 }), false);
  assert.equal(petitCompte(null), false);
});

test('coup fatal : le dernier si le fil des kills ne dit rien, aucun si personne n\'est mort', () => {
  const a = { victime: 'x', final: true, certitude: 'visée' }, b = { victime: 'x', final: true, certitude: 'suite' };
  assert.equal(coupFatal({ coups: [a, b, { victime: 'x', degats: 3 }] }, 'x'), b);
  assert.equal(coupFatal({ coups: [{ victime: 'x', degats: 3 }] }, 'x'), undefined);
});

test('bête noire : seulement parmi leurs opérateurs, avec assez de duels perdus', async () => {
  const { beteNoire } = await import('../ui/tableau-calculs.js');
  const d = (nom, kills, morts) => ({ nom, kills, morts, n: kills + morts, taux: kills / (kills + morts) });
  const duels = [d('Mute', 0, 5), d('Ace', 1, 4), d('Doc', 2, 3), d('Ela', 0, 3)];
  assert.equal(beteNoire([{ nom: 'Ace' }, { nom: 'Doc' }, { nom: 'Ela' }], duels).nom, 'Ace');
  assert.equal(beteNoire([{ nom: 'Doc' }, { nom: 'Ela' }], duels), null);
  assert.equal(beteNoire([], duels), null);
});

test('phrase de ta mort, en fin de manche', () => {
  const b = { moi: 'moi', coups: [{ final: true, victime: 'moi', tireur: 'x' }] };
  assert.equal(phraseMort(b), null);
  assert.deepEqual(phraseMort({ ...b, ma_mort: { distance: 12, angle: 140, balles: 0 } }), { tueur: 'x', detail: '12 m · dans ton dos · sans riposte' });
  assert.deepEqual(phraseMort({ ...b, ma_mort: { distance: 3, angle: 10, balles: 6 } }).detail, '3 m · face à toi');
  assert.equal(phraseMort({ ...b, ma_mort: { distance: 3, angle: 10, balles: 0, arme: 'MP5', recharge: true } }).detail, 'MP5 · 3 m · face à toi · tu rechargeais');
  assert.deepEqual(phraseMort({ moi: 'moi', ma_mort: { distance: null, angle: null, balles: null } }), { tueur: null, detail: '' });
});

test('ses armes dans la partie : la plus prise d’abord', () => {
  const m = (manche, operateur, arme, kills) => ({ manche, moi: 'x', joueurs: [{ pseudo: 'a', equipe: 0, operateur, arme, kills, inflige: 50 }] });
  const l = sesArmes([m(1, 'Ash', 'R4-C', 1), m(2, 'Ace', 'AK-12', 3), m(3, 'Ash', 'R4-C', 0), m(4, null, null, 0)], 'a');
  assert.deepEqual(l, [{ operateur: 'Ash', arme: 'R4-C', fois: 2, kills: 1, degats: 100 }, { operateur: 'Ace', arme: 'AK-12', fois: 1, kills: 3, degats: 50 }]);
  assert.deepEqual(sesArmes([], 'a'), []);
});

test('qui joue ensemble : replay, parties croisées et historiques', () => {
  const j = (pseudo, equipe, lien = 0) => ({ pseudo, equipe, lien }), b = { moi: 'Moi', joueurs: [j('A', 0, 2), j('Moi', 0, 5), j('B', 0, 3), j('C', 0, 2), j('X', 1, 1), j('Y', 1, 1), j('Z', 1, 1), j('W', 1, 1)] };
  const m = (...l) => ({ matchs: l });
  // X et Y : 2 parties gagnées ou perdues ensemble ; Z : une seule avec X, et contre W ; A et C : vus 3 fois ensemble par toi
  const stats = { X: m([9, 1], [8, -1], [7, 1]), Y: m([9, 1], [8, -1]), Z: m([7, 1], [5, 1], [4, 1], [3, -1]), W: m([5, 1], [4, 1], [3, 1]), Moi: m([50, 1], [51, 1]), A: m([50, 1], [51, 1]) };
  const g = groupesDe(b, { A: { ensemble: { C: 3 } }, B: {} }, stats);
  assert.deepEqual(Object.keys(g).sort(), ['A', 'B', 'C', 'Moi', 'X', 'Y']);
  assert.deepEqual([g.Moi.couleur, g.B.couleur, g.Moi.avec], [COULEURS[0], COULEURS[0], [{ pseudo: 'B', n: 0 }]]);
  assert.deepEqual([g.X.avec, g.A.avec], [[{ pseudo: 'Y', n: 2 }], [{ pseudo: 'C', n: 3 }]]);
  assert.equal(new Set([g.Moi.id, g.X.id, g.A.id]).size, 3);
  assert.deepEqual(groupesDe({ moi: 'Moi', joueurs: b.joueurs }, {}, {}).X, undefined);
});

test('deux duos en face : deux couleurs, même s’ils se sont déjà croisés', () => {
  const joueurs = [{ pseudo: 'Moi', equipe: 0, lien: 5 }, ...['A', 'B', 'C', 'D', 'E'].map((pseudo) => ({ pseudo, equipe: 1 }))], qui = (g) => ['A', 'B', 'C', 'D', 'E'].map((x) => g[x]?.id);
  const vus = (bc) => ({ A: { ensemble: { B: 18 } }, B: { ensemble: { C: bc } }, C: { ensemble: { D: 15 } } });
  for (const bc of [0, 2, 3]) {
    const g = groupesDe({ moi: 'Moi', mode: 'flex', joueurs }, vus(bc));
    assert.deepEqual(qui(g), [0, 0, 1, 1, undefined]);
    assert.notEqual(g.A.couleur, g.C.couleur);
    assert.deepEqual(g.B.avec, [{ pseudo: 'A', n: 18 }]);
  }
  // Un vrai groupe de 4 en flex reste entier ; en solo/duo, ce sont forcément deux duos
  assert.deepEqual(qui(groupesDe({ moi: 'Moi', mode: 'flex', joueurs }, vus(12))), [0, 0, 0, 0, undefined]);
  assert.deepEqual(qui(groupesDe({ moi: 'Moi', mode: 'solo_duo', joueurs }, vus(12))), [0, 0, 1, 1, undefined]);
});

test('forme d’un joueur', () => {
  const t = 1e12, l = (issues, age = 0) => ({ matchs: [...issues].map((c, i) => [t - age - i * 18e5, c === 'V' ? 1 : -1]) });
  assert.equal(forme(l('VVVVD'), t).texte, 'En feu ×4');
  assert.equal(forme(l('DDDDD'), t).texte, 'En chute ×5');
  assert.deepEqual([forme(l('VVVDVVDVVD'), t).texte, forme(l('VVVDVVDVVD'), t).bien], ['En forme', true]);
  assert.equal(forme(l('DVDDVDDVDD'), t).bien, false);
  for (const x of [l('VDVDVDVDVD'), l('VVV'), l('VVVVV', 4 * 864e5), {}, null]) assert.equal(forme(x, t), null);
});

test('qui bannir : l’agent le plus joué et le plus dangereux des adversaires, par camp', async () => {
  const { aBannir } = await import('../ui/tableau-calculs.js');
  const a = (nom, manches, kd = 1) => ({ nom, manches, kd });
  const l = [{ def: [a('Doc', 60, 1.4), a('Mute', 30)], att: [a('Ash', 50, 1.1)] }, { def: [a('Doc', 40, 1.2)], att: [a('Twitch', 60, 1.5)] }, { def: [a('Mute', 50, 0.8)], att: [a('Ash', 5, 3)] }];
  const b = aBannir(l);
  assert.deepEqual(b.map((x) => [x.camp, x.nom, x.joueurs]), [['def', 'Doc', 2], ['att', 'Twitch', 1]]);
  assert.ok(Math.abs(b[0].kd - 1.32) < 1e-9);
  assert.deepEqual(aBannir([...l.slice(0, 2), null, undefined, { att: [], def: [] }]), []);
  // Chacun son agent, sans rien d'exceptionnel : pas de conseil
  assert.deepEqual(aBannir(['A', 'B', 'C'].map((n) => ({ def: [a(n, 40)], att: [] }))), []);
});

test('niveau moyen, MVP et soirée', async () => {
  const { mvp, niveauEquipe, soiree } = await import('../ui/tableau-calculs.js');
  const j = (rang, kills, morts = 100) => ({ rang, saison: 44, kills, morts });
  assert.deepEqual(niveauEquipe([j(20, 100), j(22, 200), j(24, 150), null, undefined]), { rang: 22, saison: 44, kd: 1.5, joueurs: 3 });
  // Deux joueurs connus, ou trop peu de duels : rien
  assert.equal(niveauEquipe([j(20, 100), j(22, 200), j(0, 10, 10)]).kd, null);
  assert.equal(niveauEquipe([j(20, 100), j(22, 200), j(0, 100)]).rang, null);
  assert.equal(mvp({ a: { k: 4, d: 2, donnes: 300 }, b: { k: 4, d: 1, donnes: 500 }, c: { k: 1, d: 0, donnes: 900 } }), 'b');
  assert.equal(mvp({ a: { k: 0, d: 0, donnes: 0 } }), null);
  const H = 36e5, p = (partie, h, nous, eux) => ({ partie, date_ms: h * H, resultat: { nous, eux } });
  assert.deepEqual(soiree([p('m3', 10, 1, 1), p('m2', 9, 4, 1), p('m1', 2, 4, 0)], 'm3', false, 10.5 * H), { gagnees: 1, perdues: 1 });
  assert.equal(soiree([p('m1', 2, 4, 0)], 'm3', true, 10 * H), null);
});

test('joueur parti : son profil et son agent viennent des manches d’avant', async () => {
  const { avecPartis } = await import('../ui/tableau-calculs.js');
  const m = (...joueurs) => ({ joueurs }), a = { pseudo: 'A', profil: 'p1', operateur: 'Ash' }, c = { pseudo: 'C', profil: '', operateur: null };
  const parti = { pseudo: 'A', profil: '', operateur: null, kills: 0 };
  assert.deepEqual(avecPartis([m(a), m({ ...a, operateur: 'Zofia' }), m(parti, c)]).joueurs, [{ ...parti, profil: 'p1', operateur: 'Zofia', parti: true }, c]);
  const entier = m(a);
  assert.equal(avecPartis([entier]), entier, 'rien à changer : la même manche');
  assert.equal(avecPartis([]), undefined);
});

test('record battu en fin de partie', async () => {
  const { record } = await import('../ui/tableau-calculs.js');
  const l = Array.from({ length: 10 }, (_, i) => ({ partie: `m${i}`, resultat: { kills: i, degats: 100 * i } }));
  assert.deepEqual(record(l, 'x', { k: 10, donnes: 2000 }), { texte: '10 kills', avant: 9 });
  assert.deepEqual(record(l, 'x', { k: 9, donnes: 901 }), { texte: '901 dégâts', avant: 900 });
  assert.equal(record(l, 'x', { k: 9, donnes: 900 }), null);
  // La partie elle-même est déjà dans l'historique : elle ne compte pas, et il en reste trop peu
  assert.equal(record(l, 'm3', { k: 99, donnes: 0 }), null);
  assert.equal(record([...l, { partie: 'p', resultat: { kills: 50, degats: 0, partiel: true } }], 'x', undefined), null);
});

test('sites à choisir en défense', () => {
  const s = (site, gagnees, jouees, bloque = false) => ({ site, gagnees, jouees, bloque });
  assert.deepEqual(sitesAChoisir([s('a', 2, 2), s('b', 2, 4), s('c', 5, 6), s('d', 1, 4), s('e', 9, 9, true), s('f', 3, 3)]).map((x) => x.site), ['f', 'c']);
  assert.deepEqual(sitesAChoisir(undefined), []);
});

test('sites que les adversaires ne peuvent plus défendre', () => {
  const m = (manche, site, gagnee, attaque = true) => ({ manche, site, attaque, faits: { gagnee } });
  const l = [m(1, 'a', false), m(2, 'b', true), m(3, 'a', false), m(4, 'c', false, false), m(5, 'd', null)];
  assert.deepEqual([sitesExclus(l, 2), sitesExclus(l, 3), sitesExclus(l, 4), sitesExclus(l, 6)], [['a'], ['a'], [], []]);
  assert.deepEqual([sitesExclus([m(4, 'x', false), m(5, null, false)], 6), sitesExclus(undefined, 2)], [['x'], []]);
});

test('par où arrivent les attaquants adverses', () => {
  const m = (attaque, ...l) => ({ moi: 'Moi', attaque, joueurs: [{ pseudo: 'Moi', equipe: 0, arrivee: 'Toit' }, ...l.map((arrivee, i) => ({ pseudo: `E${i}`, equipe: 1, arrivee }))] });
  assert.deepEqual(leursArrivees([m(false, 'Valley', 'Valley', null), m(false, 'Exit', 'Valley'), m(true, 'Exit')]), [{ nom: 'Valley', fois: 3 }, { nom: 'Exit', fois: 1 }]);
  assert.deepEqual(leursArrivees([]), []);
});

test('site probable des adversaires : le plus joué parmi ceux qui restent', () => {
  const l = [['a', 5], ['b', 3], ['c', 1]];
  assert.deepEqual([siteProbable(l, []), siteProbable(l, ['a']), siteProbable(l, ['a', 'b', 'c']), siteProbable([['a', 5]], []), siteProbable(undefined, [])], ['a', 'b', null, null, null]);
});
