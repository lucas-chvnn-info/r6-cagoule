// Page Agents du tracker : tous tes agents de la saison, avec ceux qui te font gagner et ceux qui te coûtent des manches
const { icone } = globalThis;
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const MINIMUM = 15; // manches : en dessous, un pourcentage ne veut rien dire

/** [[nom, a|d, manches, gagnées, kd, % hs]] → { att, def }, les plus joués d'abord */
export function parCamp(tous) {
  const l = (tous || []).map(([nom, camp, manches, gagnees, kd, hs]) => ({ nom, camp, manches, taux: manches ? gagnees / manches : 0, kd, hs })).sort((a, b) => b.manches - a.manches);
  return { def: l.filter((o) => o.camp === 'd'), att: l.filter((o) => o.camp === 'a') };
}

/** Dans un camp : le meilleur et le pire taux de manches gagnées, seulement s'ils sortent vraiment du lot */
export function reperes(l) {
  const assez = l.filter((o) => o.manches >= MINIMUM).sort((a, b) => b.taux - a.taux), haut = assez[0], bas = assez.at(-1);
  return { mieux: haut?.taux >= 0.53 ? haut : null, pire: bas !== haut && bas?.taux <= 0.45 ? bas : null };
}

export function agentsSaisonHtml(tous, nomSaison, moi = true) {
  const camps = parCamp(tous);
  if (!camps.def.length && !camps.att.length) return '';
  const camp = (titre, l) => {
    const { mieux, pire } = reperes(l), max = Math.max(1, ...l.map((o) => o.manches));
    const marque = (o) => (o === mieux ? `<em class="plus" title="${moi ? 'Ton' : 'Son'} meilleur taux de manches gagnées de ce côté">${moi ? 'Te fait gagner' : 'Son meilleur'}</em>` : o === pire ? `<em class="moins" title="${moi ? 'Ton' : 'Son'} plus faible taux de manches gagnées de ce côté">${moi ? 'Te coûte cher' : 'Son point faible'}</em>` : '');
    return `<div><div class="as-ligne entete"><span></span><span>${titre}</span><span>Manches</span><span>Gagnées</span><span>KD</span><span title="Kills en pleine tête">HS</span></div>${l.slice(0, 8).map((o) => `<div class="as-ligne${o.manches < MINIMUM ? ' peu' : ''}"${o.manches < MINIMUM ? ' title="Peu de manches : à prendre avec prudence"' : ''}>${icone(o.nom)}<span class="as-nom"><strong>${esc(o.nom)}</strong>${marque(o)}</span><span class="tk-manches"><i style="width:${(34 * o.manches) / max}px"></i>${o.manches}</span><span>${Math.round(100 * o.taux)} %</span><span>${o.kd.toFixed(2)}</span><span>${Math.round(o.hs)} %</span></div>`).join('')}</div>`;
  };
  return `<h2>${moi ? 'Tes' : 'Ses'} agents cette saison <small class="discret" title="Toutes les parties de la saison, même sans l'app">${esc(nomSaison)}</small></h2><div class="as-camps">${camp('Défense', camps.def)}${camp('Attaque', camps.att)}</div>`;
}

/** Rappel pour la clé du service de stats : dès 14 jours avant la fin, ou si elle est refusée. '' : rien à dire */
export function rappelCle(cle, maintenant = Date.now()) {
  if (!cle) return '';
  const jours = Math.ceil((Date.parse(cle.expire) - maintenant) / 864e5);
  if (cle.refusee) return '<strong>La clé des stats ne marche plus.</strong> Les rangs ne se mettent plus à jour : il en faut une nouvelle sur r6.arenyze.com.';
  if (!(jours <= 14)) return '';
  return `<strong>La clé des stats ${jours > 1 ? `expire dans ${jours} jours` : jours === 1 ? 'expire demain' : 'a sans doute expiré'}.</strong> Sans elle, plus de rangs : prends-en une nouvelle sur r6.arenyze.com.`;
}
