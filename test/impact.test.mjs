import test from 'node:test';
import assert from 'node:assert/strict';
import { objectif, retenir, mesArmes, armesParAgent, conseilArmes, conseilVisee, visee, conseilDuels, duels, impact, conseilImpact, conseilTemps, nomTranche, parTemps } from '../ui/impact.js';
import { viseeHtml } from '../ui/tracker-vues.js';

const m = (f, attaque = true) => ({ attaque, lieux: [], faits: { gagnee: false, kills: 0, mort: true, premier: null, vengee: false, venges: 0, clutch: null, ...f } });
const l = (n, f, a) => Array.from({ length: n }, () => m(f, a));

test('impact : rien avec trop peu de manches ou des manches sans faits', () => {
  assert.equal(impact(l(9, {})), null);
  assert.equal(impact(Array.from({ length: 40 }, () => ({ lieux: [], attaque: true }))), null);
});
test('impact : calculs et camps', () => {
  const i = impact([...l(4, { kills: 1 }), ...l(3, { mort: false }), ...l(1, { vengee: true }), ...l(8, {}), ...l(2, { clutch: 3, gagnee: true, premier: true }), ...l(2, { clutch: 4, premier: false }, false)]);
  assert.equal(i.manches, 20);
  assert.equal(i.utiles, 0.4);
  assert.ok(Math.abs(i.survie - 0.15) < 1e-9);
  assert.deepEqual(i.clutchs, { gagnes: 2, total: 4, record: 3 });
  assert.deepEqual(i.premier, { faits: 2, subis: 2, gagnees: [null, null] });
  assert.equal(impact([...l(12, {}), ...l(12, {}, false)], 'defense').manches, 12);
});
test('impact : manches gagnées selon le premier sang', () => {
  const g = (n, premier, gagnee) => l(n, { premier, gagnee });
  assert.deepEqual(impact([...g(6, true, true), ...g(2, true, false), ...g(3, false, true), ...g(9, false, false), ...g(5, null, true)]).premier.gagnees, [0.75, 0.25]);
  assert.deepEqual(impact([...g(7, true, true), ...g(5, true, null), ...g(9, false, false)]).premier.gagnees, [null, 0]);
});
test('impact : un conseil seulement si un chiffre se détache', () => {
  assert.equal(conseilImpact(null), null);
  assert.match(conseilImpact(impact([...l(20, { premier: false, vengee: true }), ...l(20, { mort: false })])), /premier/);
  // Mort à toutes les manches ; puis 30 % de survie (la moyenne) sans jamais être vengé ; puis vengé comme la moyenne : rien
  assert.match(conseilImpact(impact(l(40, { kills: 1 }))), /0 % des manches, contre 30 %/);
  assert.match(conseilImpact(impact([...l(50, { kills: 1 }), ...l(22, { mort: false })])), /vengées/);
  assert.equal(conseilImpact(impact([...l(43, {}), ...l(7, { vengee: true }), ...l(22, { mort: false })])), null);
  assert.equal(conseilImpact(impact([...l(15, { vengee: true }), ...l(15, { mort: false })])), null);
});

test('temps : la préparation ne compte pas, les extrêmes restent dans le tableau', () => {
  const x = (t, kill) => ({ t, kill }), m = (attaque, ...lieux) => ({ attaque, lieux });
  const l = parTemps([m(true, ...Array(10).fill(x(50, false)), x(40, false), x(76, true)), m(false, ...Array(8).fill(x(300, true)))]);
  assert.deepEqual([l[0].morts, l[1].kills, l[5].kills], [11, 1, 8]);
  assert.equal(nomTranche(l[1]), '0:30 – 1:00');
  assert.match(conseilTemps(l), /entre 0:00 et 0:30/);
  assert.equal(parTemps([m(true, x(50, true))]), null);
  assert.equal(parTemps([m(true, ...Array(30).fill(x(50, true)))], 'defense'), null);
  assert.equal(conseilTemps(null), null);
});

test('duels : distance, regard et conseils nets seulement', () => {
  const x = (kill, d, angle) => ({ kill, t: 80, moi: [0, 0, 0], lui: [d * 10, 0, 0], angle }), manche = (l) => ({ attaque: true, lieux: l });
  assert.equal(duels([manche([x(true, 3)])]), null);
  const d = duels([manche([...Array(14).fill(x(true, 3, 10)), ...Array(4).fill(x(false, 4, 20)), ...Array(3).fill(x(true, 15, 170)), ...Array(12).fill(x(false, 15, 160)), { kill: true, t: 1, moi: [0, 0, 0], lui: null }])]);
  assert.deepEqual(d.portees.map((p) => [p.kills, p.morts]), [[14, 4], [0, 0], [3, 12], [0, 0]]);
  assert.deepEqual([d.morts, d.kills], [{ n: 16, face: 4, cote: 0, dos: 12 }, { n: 17, face: 14, cote: 0, dos: 3 }]);
  // Trop peu de morts pour parler des flancs : le conseil porte sur la distance
  assert.match(conseilDuels(d), /moins de 5 m.*10 à 20 m/);
  const portees = (...l) => ({ morts: { n: 0 }, portees: l.map(([nom, kills, morts]) => ({ nom, kills, morts })) });
  assert.equal(conseilDuels(portees(['Loin', 9, 6], ['Entre étages', 12, 15])), null);
  assert.match(conseilDuels(portees(['Loin', 45, 30], ['Près', 24, 45])), /« loin ».*« près »/);
  assert.match(conseilDuels({ ...d, morts: { n: 30, face: 15, cote: 9, dos: 6 } }), /^50 %/);
  assert.equal(duels([manche(Array(30).fill(x(true, 3)))], 'defense'), null);
  // Un C4 n'est pas un duel à distance : compté à part
  const g = duels([manche([...Array(20).fill(x(true, 3)), ...Array(3).fill({ ...x(false, 3), par: 'C4' }), { ...x(false, 3), par: 'Piège EDD' }])]);
  assert.deepEqual([g.portees[0].morts, g.gadgets], [0, { kills: [], morts: [['C4', 3], ['Piège EDD', 1]] }]);
});

test('ta visée : médianes, arme épaulée, conseil net seulement', () => {
  const l = (kill, mire, vise) => ({ kill, moi: [0, 0, 0], lui: [50, 0, 0], t: 60, mire, vise });
  const m = (n, mort) => Array.from({ length: n }, (_, i) => ({ attaque: true, lieux: [l(true, 30 + (i % 3) * 10, true), l(false, 120, i % 10 < mort)], mires: [50, 60] }));
  assert.equal(visee(m(10, 5)), null);
  const v = visee(m(30, 3));
  assert.deepEqual([v.n, v.toi, v.autres, v.morts, v.epaule.kills.part, v.epaule.morts.part], [30, 4, 5.5, 12, 1, 0.3]);
  assert.match(conseilVisee(v), /^Dans 70 %/);
  assert.match(conseilVisee(visee(m(30, 8))), /Très bon placement/);
  assert.equal(visee(m(30, 3), 'defense'), null);
  assert.deepEqual(visee(m(30, 3).map((x, i) => (i ? x : { ...x, lieux: x.lieux.map((y) => ({ ...y, kill: true, seule: true })) }))).exploits.flick, 0);
  assert.match(viseeHtml(v, null), /4,0°/);
});

test('balles par kill et morts sans riposte', () => {
  const l = (kill, balles) => ({ kill, moi: [0, 0, 0], lui: [50, 0, 0], t: 60, mire: 40, balles });
  const m = Array.from({ length: 30 }, (_, i) => ({ attaque: true, lieux: [l(true, 3 + (i % 3)), l(false, i % 4 ? 0 : 2)], echanges: [[5, i % 2], [0, 0]] }));
  const v = visee(m);
  assert.deepEqual([v.balles.toi, v.balles.autres, v.surpris.autres], [4, 5, 0.5]);
  assert.equal(Math.round(v.surpris.toi * 100), 73);
  assert.match(conseilVisee(v), /73 % de tes morts/);
  assert.match(viseeHtml(v, null), /balles par kill/);
  assert.equal(visee(m.map((x) => ({ ...x, lieux: x.lieux.map((y) => ({ ...y, balles: undefined })), echanges: undefined }))).balles, null);
});

test('duels d\'un étage à l\'autre : à part, et seulement s\'il y en a assez', () => {
  const x = (kill, dz, d = 30) => ({ kill, moi: [0, 0, 0], lui: [d, 0, dz] }), m = (n) => [{ attaque: true, lieux: [...Array.from({ length: 20 }, () => x(true, 0)), ...Array.from({ length: n }, (_, i) => x(i % 2 === 0, 40)), x(false, 40, 200)] }];
  const l = duels(m(6)).portees;
  assert.deepEqual(l.at(-1), { nom: 'Entre étages', kills: 3, morts: 3 });
  assert.equal(l.reduce((t, p) => t + p.kills + p.morts, 0), 27);
  assert.equal(duels(m(4)).portees.length, 4);
});

test('tes armes : kills et morts par arme, ce qui te tue, morts en rechargeant', () => {
  const k = (arme, headshot = false) => ({ kill: true, arme, headshot }), d = (arme, sienne, recharge) => ({ kill: false, arme, sienne, recharge });
  const m = (attaque, lieux) => ({ attaque, armes: [{ nom: 'R4-C', tirs: 40, touches: 4, degats: 150 }], lieux });
  const l = Array.from({ length: 6 }, () => m(true, [k('R4-C', true), k('R4-C'), k('M45 MEUSOC'), d('R4-C', 'MP5', true)]));
  const a = mesArmes(l);
  assert.deepEqual(a.armes.map((x) => [x.nom, x.kills, x.morts, x.tetes, x.degats / (x.manches || 1)]), [['R4-C', 12, 6, 6, 150], ['M45 MEUSOC', 6, 0, 0, 0]]);
  assert.deepEqual([a.elles, a.morts, a.recharge], [[['MP5', 6]], 6, 6]);
  assert.match(conseilArmes(a), /tu recharges, contre 9 % en moyenne/);
  assert.equal(mesArmes(l, 'defense'), null);
  // Manches lues avant que l'arme soit connue : rien
  assert.equal(mesArmes([{ attaque: true, lieux: Array.from({ length: 20 }, () => ({ kill: true })) }]), null);
});

test('quelle arme prendre : seulement de vrais choix, et un avis avec assez de manches', () => {
  const m = (operateur, armes, kills = 0) => ({ operateur, attaque: true, armes: armes.map(([nom, degats]) => ({ nom, tirs: 10, touches: 2, degats })), lieux: Array.from({ length: kills }, () => ({ kill: true, arme: armes[0][0] })) });
  const n = (k, f) => Array.from({ length: k }, f);
  const l = [...n(9, () => m('Ash', [['R4-C', 90], ['M45', 10]], 1)), ...n(8, () => m('Ash', [['G36C', 50]])), ...n(9, () => m('Ace', [['AK-12', 80]], 1)), ...n(4, () => m('Ace', [['M1014', 20]])), ...n(9, () => m('Doc', [['MP5', 60]])), ...n(9, () => { const x = m('Doc', [['Bailiff 410', 90]]); x.armes[0].secondaire = true; return x; })];
  const r = armesParAgent(l);
  assert.deepEqual(r.map((x) => [x.operateur, x.armes.map((a) => a.nom), x.mieux]), [['Ash', ['R4-C', 'G36C'], 'R4-C'], ['Ace', ['AK-12', 'M1014'], null]]);
  assert.deepEqual(armesParAgent(l, 'defense'), []);
});

test('à retenir : les vrais faits de la partie, sans reprocher ce qui arrive à tous', () => {
  const k = (plus) => ({ kill: true, moi: [0, 0, 0], lui: [0, 100, 0], arme: 'F2', ...plus }), mort = (plus) => ({ kill: false, moi: [0, 0, 0], lui: null, balles: 3, ...plus });
  const manche = (f, ...lieux) => ({ ...m(f), lieux });
  assert.deepEqual(retenir([]), []);
  assert.deepEqual(retenir([manche({ premier: false }, mort({ balles: 0 })), manche({ kills: 1, mort: false }, k())]), []);
  const l = retenir([
    manche({ kills: 3, premier: true, clutch: 2, gagnee: true, mort: false }, k(), k({ lui: [0, 310, 0] }), k({ arme: 'C4', par: 'C4' })),
    manche({ premier: false, venges: 2 }, mort({ recharge: true, balles: 0 })), manche({ premier: false, kills: 1 }, k(), mort({ recharge: true, balles: 0 })), manche({}, mort({ balles: 0 })),
  ]);
  assert.deepEqual(l.filter((x) => x.bien).map((x) => x.texte), ['Clutch 1 contre 2', '3 kills en une manche', '1 premier kill', '3 kills au F2']);
  assert.deepEqual(l.filter((x) => !x.bien).map((x) => x.texte), ['Tombé en premier 2 fois', 'Mort en rechargeant 2 fois', '3 morts sans riposter']);
});

test('objectif de la semaine : le point faible, à mi-chemin de la moyenne', () => {
  const q = (n, f, date_ms, lieux = []) => l(n, f).map((x) => ({ ...x, date_ms, lieux })), L = 1000;
  assert.equal(objectif(q(39, {}, 1), L), null);
  // Survie 20 % (moyenne 30), le reste au niveau
  const avant = [...q(20, { mort: false, kills: 1 }, 1), ...q(50, { kills: 1 }, 1), ...q(30, {}, 1)];
  assert.deepEqual(objectif(avant, L), { genre: 'survie', texte: 'Survivre à 25 % des manches', cible: 25, avant: 20, valeur: null, manches: 0, part: 0, fait: false });
  const pas = objectif([...avant, ...q(2, { mort: false }, 2000), ...q(8, {}, 2000)], L);
  assert.deepEqual([pas.cible, pas.valeur, pas.part, pas.fait], [25, 20, 0.8, false]);
  assert.deepEqual(((x) => [x.part, x.fait])(objectif([...avant, ...q(3, { mort: false }, 2000), ...q(5, {}, 2000)], L)), [1, false]);
  assert.equal(objectif([...avant, ...q(5, { mort: false }, 2000), ...q(10, {}, 2000)], L).fait, true);
  // Au niveau partout : pas d'objectif inventé
  assert.equal(objectif([...q(32, { mort: false }, 1), ...q(35, { kills: 1 }, 1), ...q(33, {}, 1)], L), null);
  // Moins, c'est mieux
  const tir = objectif([...q(40, { mort: false, kills: 1 }, 1), ...q(60, { kills: 1 }, 1, [{ kill: false, recharge: true }]), ...q(140, { kills: 1, mort: false }, 1, [{ kill: false }])].slice(0, 200).concat(q(20, { mort: false }, 2000, [{ kill: false }])), L);
  assert.deepEqual([tir.genre, tir.valeur, tir.fait], ['recharge', 0, true]);
});

test('avance et retard de deux joueurs', () => {
  const i = impact([...l(9, { avance: 2, retard: 0, gagnee: true }), ...l(1, { avance: 3, retard: 0, gagnee: false }), ...l(7, { avance: 1, retard: 2, gagnee: false })]);
  assert.deepEqual([i.avance, i.retard], [{ n: 10, gagnees: 9, part: 0.9 }, null]);
  // Manches rangées avant cette mesure : rien d'affiché
  assert.equal(impact(l(20, { gagnee: true })).avance, null);
  const r = retenir([...l(1, { avance: 2, gagnee: false }), ...l(2, { retard: 3, gagnee: true }), ...l(1, { retard: 3, clutch: 3, gagnee: true })].map((m) => ({ ...m, lieux: [] })));
  assert.deepEqual(r, [{ texte: 'Clutch 1 contre 3', bien: true }, { texte: '2 remontées à deux de moins', bien: true }, { texte: 'Avance de deux joueurs perdue', bien: false }]);
});
