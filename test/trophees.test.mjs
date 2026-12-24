import test from 'node:test';
import assert from 'node:assert/strict';
import { TROPHEES, calculer, comparer, resumerR6, serieJours } from '../ui/trophees.js';

const j = (n, h = 20) => new Date(2026, 9, 20 + n, h).getTime(); // passe le changement d'heure d'octobre
const s = (n, plus = {}) => ({ date_ms: j(n), ...plus });

test('trophées : jours à la suite, même au changement d\'heure', () => {
  assert.equal(serieJours([]), 0);
  assert.equal(serieJours([s(0), s(1), s(1), s(4), s(5), s(6), s(7)]), 4);
});
test('trophées : rien au départ, Rainbow Six fermé sans suivi', () => {
  const l = calculer({});
  assert.equal(l.length, TROPHEES.length);
  assert.ok(l.every((t) => t.niveau === 0 && Number.isFinite(t.progres)));
  assert.ok(l.filter((t) => t.r6).every((t) => t.ferme));
});
const r6 = (gagnees) => ({ gagnees, kills: 0, maps: 0, operateurs: 0 });
test('trophées : niveaux et progression', () => {
  const t = Object.fromEntries(calculer({ parties: Array.from({ length: 30 }, (_, i) => s(i)), clips: [{ nom: 'ACE · Ash' }, { nom: '3K · Ace · Border', favori: true }, { nom: 'Clip' }], r6: r6(400) }).map((x) => [x.id, x]));
  assert.deepEqual([t.parties.niveau, t.parties.valeur, t.parties.prochain], [1, 30, 150]);
  assert.equal(t.serie.niveau, 4);
  assert.equal(t.ace.valeur, 1);
  assert.equal(t.multi.valeur, 2);
  assert.deepEqual([t.victoires.niveau, t.victoires.prochain, t.victoires.progres], [4, null, 1]);
});
test('trophées : nouveaux niveaux annoncés une fois, jamais perdus', () => {
  const premier = comparer(calculer({ r6: r6(60) }), null);
  assert.equal(premier.nouveaux.length, 0);
  const suite = comparer(calculer({ r6: r6(160) }), premier.vus);
  assert.deepEqual(suite.nouveaux.map((t) => t.id), ['victoires']);
  const baisse = calculer({ r6: r6(3) });
  assert.equal(comparer(baisse, suite.vus).nouveaux.length, 0);
  assert.equal(baisse.find((t) => t.id === 'victoires').niveau, 3);
});
test('trophées : pas d\'annonce pour un trophée ajouté ou des clips enfin lus', () => {
  const clips = [{ nom: 'ACE · Ash', favori: true }], vus = comparer(calculer({ r6: r6(60) }), null).vus;
  assert.ok(!('ace' in vus) && vus.victoires > 0);
  const r = comparer(calculer({ r6: r6(60), clips }), vus);
  assert.deepEqual(r.nouveaux, []);
  assert.equal(r.vus.ace, 1);
  delete r.vus.victoires;
  assert.deepEqual(comparer(calculer({ r6: r6(60), clips }), r.vus).nouveaux, []);
});
test('trophées : bilans Rainbow Six additionnés', () => {
  assert.equal(resumerR6([null]), null);
  const b = { parties: 9, maps: [{ nom: 'Villa', gagnees: 3, connues: 4, kills: 20 }], operateurs: [{ nom: 'Ash' }, { nom: 'Jäger' }] };
  assert.deepEqual(resumerR6([b, { ...b, operateurs: [{ nom: 'Ash' }] }]), { gagnees: 6, kills: 40, maps: 1, operateurs: 2, clutchs: 0, premiers: 0, balles: 0, flicks: 0 });
  const faits = (f) => ({ faits: { clutch: null, premier: null, gagnee: true, ...f } });
  const r = resumerR6([b], [faits({ clutch: 2 }), faits({ clutch: 3, gagnee: false }), faits({ premier: true }), { faits: null }]);
  assert.deepEqual([r.clutchs, r.premiers], [1, 1]);
  const d = resumerR6([b], [{ lieux: [{ kill: true, seule: true }, { kill: true, flick: 90 }, { kill: true }] }, { lieux: [{ kill: true, seule: true }, { kill: false }] }]);
  assert.deepEqual([d.balles, d.flicks], [2, 1]);
});
