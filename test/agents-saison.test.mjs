import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.icone = () => "[icone]";
const { agentsSaisonHtml, parCamp, rappelCle, reperes } = await import('../ui/agents-saison.js');
const T = [['Zofia', 'a', 52, 16, 0.93, 47.5], ['Doc', 'd', 124, 72, 0.99, 82.6], ['Kaid', 'd', 56, 26, 0.79, 46], ['Ash', 'a', 5, 5, 3, 50], ['Grim', 'a', 59, 21, 0.72, 58], ['<b>', 'd', 2, 0, 0, 0]];

test('agents de la saison : par camp, les plus joués d’abord, repères seulement avec assez de manches', () => {
  const c = parCamp(T);
  assert.deepEqual([c.def.map((o) => o.nom), c.att.map((o) => o.nom)], [['Doc', 'Kaid', '<b>'], ['Grim', 'Zofia', 'Ash']]);
  assert.deepEqual([reperes(c.def).mieux.nom, reperes(c.def).pire], ['Doc', null]);
  assert.deepEqual([reperes(c.att).mieux, reperes(c.att).pire.nom], [null, 'Zofia']);
  assert.deepEqual(reperes(c.def.slice(0, 1)).pire, null);
  const h = agentsSaisonHtml(T, 'Vital Signal');
  assert.ok(h.includes('58 %') && h.includes('31 %') && !h.includes('<b>') && h.match(/Te fait gagner/g).length === 1);
  const lui = agentsSaisonHtml(T, 'x', false);
  assert.ok(lui.includes('Ses agents') && lui.includes('Son point faible') && !/\b(Te|Ton|Tes) /.test(lui));
  assert.equal(agentsSaisonHtml([], 'x') + agentsSaisonHtml(null, 'x'), '');
});

test('rappel de la clé : 14 jours avant, puis si elle est refusée', () => {
  const j = (d) => Date.parse(d);
  assert.equal(rappelCle(null) + rappelCle({ expire: '2027-02-20' }, j('2027-02-01')) + rappelCle({ expire: 'x' }), '');
  assert.ok(rappelCle({ expire: '2027-02-20' }, j('2027-02-10')).includes('dans 10 jours'));
  assert.ok(rappelCle({ expire: '2027-02-20' }, j('2027-02-19')).includes('demain'));
  assert.ok(rappelCle({ expire: '2027-02-20' }, j('2027-02-25')).includes('expiré'));
  assert.ok(rappelCle({ expire: '2027-02-20', refusee: true }, j('2027-01-01')).includes('ne marche plus'));
});
