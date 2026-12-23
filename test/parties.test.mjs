import test from 'node:test';
import assert from 'node:assert/strict';
import { completer, aRevoir, dateDossier, filtrer, issue, fusionner } from '../ui/parties.js';

const p = (partie, quand, map, nous, eux) => ({ partie, date_ms: new Date(quand).getTime(), map, resultat: nous == null ? null : { nous, eux } });

test('date lue dans le nom du dossier du jeu', () => {
  assert.equal(dateDossier('Match-2026-12-16_00-37-20-14364'), new Date(2026, 11, 16, 0, 37, 20).getTime());
  assert.equal(dateDossier('Match-abc'), null);
});
test('seulement les replays encore présents, même inconnus de l\'historique', () => {
  const l = aRevoir(['Match-2026-12-16_00-37-20-1', 'a', 'a'], [p('a', '2026-12-15T21:00', 'Bank', 4, 1), p('effacée', '2026-12-17T21:00', 'Villa', 4, 1)]);
  assert.deepEqual(l.map((x) => [x.partie, x.map]), [['Match-2026-12-16_00-37-20-1', null], ['a', 'Bank']]);
});
test('filtres par map et par résultat ; une partie sans résultat n\'est ni gagnée ni perdue', () => {
  const l = [p('a', '2026-12-15T21:00', 'Bank', 4, 1), p('b', '2026-12-15T22:00', 'Bank', 2, 4), p('c', '2026-12-15T23:00', 'Villa', 4, 3), p('d', '2026-12-15T23:30', 'Villa')];
  assert.deepEqual(filtrer(l, { map: 'Bank', issue: 'gagnee' }).map((x) => x.partie), ['a']);
  assert.deepEqual(filtrer(l, { issue: 'perdue' }).map((x) => x.partie), ['b']);
  assert.equal(filtrer(l).length, 4);
  assert.equal(issue(null), '');
});

test('partie inconnue du tracker : complétée par son replay, sans toucher au reste', () => {
  const p = { partie: 'x', map: null, resultat: null }, lu = { map: 'Nighthaven Labs', mode: 'rapide', manches: 7, nous: 3, eux: 4, operateur: 'Bandit' };
  const c = completer(p, lu);
  assert.deepEqual([c.map, c.mode, c.resultat.nous, c.resultat.eux, c.resultat.partiel], ['Nighthaven Labs', 'rapide', 3, 4, true]);
  assert.equal(completer(p, null), p);
  assert.equal(completer(p, { ...lu, nous: 0, eux: 0 }).resultat, null);
  assert.equal(completer({ ...p, map: 'Bank', resultat: { nous: 4 } }, lu).resultat.nous, 4);
});

test('accueil : les parties jouées sans le suivi viennent des replays', () => {
  const connue = { partie: 'Match-2026-12-20_20-00-00-1', date_ms: new Date(2026, 11, 20, 20).getTime(), map: 'Bank' };
  const l = fusionner(['Match-2026-12-21_16-59-20-2', connue.partie, 'autre dossier'], [connue]);
  assert.deepEqual(l.map((p) => [p.partie, p.map]), [['Match-2026-12-21_16-59-20-2', null], [connue.partie, 'Bank']]);
});
