// Ta place dans l'équipe, d'après les tableaux des scores gardés (r6_historique → resultat.scores).
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const mieux = (a, b) => b.kills - a.kills || b.degats - a.degats || a.morts - b.morts;

/** { parties, places: [1er … 5e], mvp, kills, degats, potes: [{ profil, pseudo, parties, kd, degats }] } sur les parties
 *  suivies en entier ; null avant `min` parties. `kills` et `degats` : ta part de ceux de l'équipe, de 0 à 1.
 *  Les noms cachés (« pseudo:… ») ne sont jamais rangés dans les coéquipiers : rien ne dit que c'est la même personne. */
export function placeEquipe(parties, min = 3) {
  const r = { parties: 0, places: [0, 0, 0, 0, 0], mvp: 0 }, t = { k: 0, tk: 0, d: 0, td: 0 }, potes = new Map();
  for (const p of [...parties].sort((a, b) => a.date_ms - b.date_ms)) {
    const l = p.resultat?.partiel ? [] : [...(p.resultat?.scores || [])].sort(mieux), nous = l.filter((j) => j.avec), place = nous.findIndex((j) => j.profil === p.moi);
    if (place < 0 || nous.length < 2) continue;
    const moi = nous[place];
    r.parties++;
    r.places[Math.min(place, 4)]++;
    if (l[0] === moi && moi.kills) r.mvp++;
    t.k += moi.kills; t.d += moi.degats;
    for (const j of nous) {
      t.tk += j.kills; t.td += j.degats;
      if (j === moi || !j.profil || j.profil.startsWith('pseudo:')) continue;
      const x = potes.get(j.profil) || { profil: j.profil, parties: 0, kills: 0, morts: 0, degats: 0 };
      x.pseudo = j.pseudo; x.parties++; x.kills += j.kills; x.morts += j.morts; x.degats += j.degats;
      potes.set(j.profil, x);
    }
  }
  if (r.parties < min) return null;
  return { ...r, kills: t.tk ? t.k / t.tk : null, degats: t.td ? t.d / t.td : null,
    potes: [...potes.values()].filter((x) => x.parties >= min).map((x) => ({ profil: x.profil, pseudo: x.pseudo, parties: x.parties, kd: x.morts ? x.kills / x.morts : x.kills, degats: Math.round(x.degats / x.parties) })).sort((a, b) => b.kd - a.kd || b.parties - a.parties) };
}

export function equipeHtml(e) {
  const haut = Math.max(...e.places), pc = (x) => (x == null ? '–' : `${Math.round(100 * x)} %`);
  const places = e.places.map((n, i) => `<div title="${n} partie${n > 1 ? 's' : ''} sur ${e.parties}"><b>${n}</b><i style="height:${n ? Math.max(4, Math.round((64 * n) / haut)) : 2}px"></i><small>${i ? `${i + 1}e` : '1er'}</small></div>`).join('');
  const potes = e.potes.slice(0, 6).map((j) => `<button class="tk-rival" data-duo="${esc(j.profil)}" data-nom="${esc(j.pseudo)}" title="Voir ses stats"><span><strong>${esc(j.pseudo)}</strong><small>${j.parties} parties avec toi</small></span><b title="Son KD quand il joue avec toi">${j.kd.toFixed(2)}</b><span title="Ses dégâts par partie">${j.degats}</span></button>`).join('');
  return `<h2>Ta place dans l'équipe<small class="discret">${e.parties} parties</small></h2>
    <div class="eq-haut"><div class="eq-places">${places}</div>
      <div class="tk-chiffres"><div title="Le plus de kills des dix joueurs"><b>${e.mvp}</b><small>MVP</small></div><div title="Ta part des kills de l'équipe. À cinq, la moyenne est 20 %"><b>${pc(e.kills)}</b><small>des kills</small></div><div title="Ta part des dégâts de l'équipe. À cinq, la moyenne est 20 %"><b>${pc(e.degats)}</b><small>des dégâts</small></div></div></div>
    ${potes ? `<div class="eq-potes"><div class="tk-rival eq-entete"><span>Avec toi</span><b>KD</b><span>Dégâts</span></div>${potes}</div>` : ''}`;
}
