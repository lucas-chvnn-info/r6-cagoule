// Profil du tracker : saison choisie, rangs flex et solo/duo, chiffres du classement choisi. Rien n'est chargé ici.

const NOMS = ['Black Ice', 'Dust Line', 'Skull Rain', 'Red Crow', 'Velvet Shell', 'Health', 'Blood Orchid', 'White Noise', 'Chimera', 'Para Bellum', 'Grim Sky', 'Wind Bastion',
  'Burnt Horizon', 'Phantom Sight', 'Ember Rise', 'Shifting Tides', 'Void Edge', 'Steel Wave', 'Shadow Legacy', 'Neon Dawn', 'Crimson Heist', 'North Star', 'Crystal Guard', 'High Calibre',
  'Demon Veil', 'Vector Glare', 'Brutal Swarm', 'Solar Raid', 'Commanding Force', 'Dread Factor', 'Heavy Mettle', 'Deep Freeze', 'Deadly Omen', 'New Blood', 'Twin Shells', 'Collision Point',
  'Prep Phase', 'Daybreak', 'High Stakes', 'Tenfold Pursuit', 'Silent Hunt', 'System Override', 'Split Fire', 'Vital Signal'];
/** Début de Vital Signal : la dernière saison connue de cette version. Les suivantes arrivent avec les stats. */
const DERNIERE = { saison: 44, depuis: Date.UTC(2026, 11, 1) };

export const codeSaison = (id) => `Y${Math.floor((id - 1) / 4) + 1}S${((id - 1) % 4) + 1}`;
export const nomSaison = (id, recu = '') => recu || NOMS[id - 1] || codeSaison(id);

/** Saison en cours : la plus récente entre celle connue de l'app et celles vues dans les stats */
export const saisonEnCours = (vues = [], maintenant = Date.now()) => Math.max(maintenant >= DERNIERE.depuis ? DERNIERE.saison : 0, ...vues.map((x) => x?.saison || 0));

const parties = (x) => (x ? x.victoires + x.defaites + x.abandons : 0);

/** Saisons d'un joueur, la plus récente d'abord : les stats du moment, puis celles gardées */
export function saisonsDe(stats, gardees = []) {
  const m = new Map();
  for (const x of [stats, ...gardees]) {
    if (!x?.saison) continue;
    const a = m.get(x.saison);
    if (!a) m.set(x.saison, x);
    // Même saison deux fois : la photo la plus avancée, avec le détail et le solo/duo de l'autre s'ils manquent
    else {
      const [plus, moins] = parties(x) > parties(a) ? [x, a] : [a, x];
      m.set(x.saison, { ...plus, solo_duo: plus.solo_duo || moins.solo_duo, legende: plus.legende || moins.legende, nom: plus.nom || moins.nom, details: plus.details || moins.details });
    }
  }
  // Ancien classement : la source ne donne plus le rang, mais une place veut dire Champion
  for (const [n, x] of m) if (n < 28 && x.place > 0 && !x.rang) m.set(n, { ...x, rang: 25, pic_saison: 25 });
  return [...m.values()].sort((a, b) => b.saison - a.saison);
}

/** Ce qui est affiché : la saison et le classement demandés, sinon la dernière saison et le classement le plus joué */
export function choisir(liste, { saison = null, file = '' } = {}) {
  const x = liste.find((s) => s.saison === saison) || liste[0] || null;
  const duo = x?.solo_duo || null;
  const f = !duo ? 'flex' : file || (parties(duo) > parties(x) || !x.rang ? 'solo_duo' : 'flex');
  return { x, file: f, chiffres: f === 'solo_duo' ? duo : x };
}

const pct = (a, b) => (b ? `${Math.round((100 * a) / b)} %` : '–');
const s = (n) => (n > 1 ? 's' : '');
const tuile = (titre, valeur, detail = '', aide = '') => `<div class="r6-tuile"${aide ? ` title="${aide}"` : ''}><small>${titre}</small><div>${valeur}</div>${detail ? `<small class="discret">${detail}</small>` : ''}</div>`;

function carteRang(titre, r, saison, file, actif, choix) {
  const p = r.points % 100, max = r.rang >= (saison >= 42 ? 40 : 36), pic = r.pic_saison;
  const dedans = `<span class="pr-logo">${logoPlace(r, saison, 56)}</span><span class="pr-texte"><small>${titre}</small>
    <span class="pr-points">${r.rang && r.points ? `<b>${r.points}</b> points` : `${parties(r)} partie${s(parties(r))}`}</span>
    ${r.rang && r.points ? `<i class="pr-jauge" title="${max ? 'Rang le plus haut' : `Encore ${100 - p} points pour la division suivante`}"><i style="width:${max ? 100 : p}%"></i></i>` : ''}
    ${pic ? `<span class="pr-pic">Pic ${logoRang(pic, saison, 20)}${r.details?.pic_points ? ` · ${r.details.pic_points}` : ''}</span>` : ''}</span>`;
  return choix ? `<button class="pr-rang${actif ? ' actif' : ''}" data-file="${file}" aria-pressed="${actif}">${dedans}</button>` : `<div class="pr-rang actif seul">${dedans}</div>`;
}

/** Tout le haut du profil. `liste` : saisonsDe() ; `choix` : { saison, file } ; `enCours` : saisonEnCours() */
export function profilHtml({ pseudo, sousTitre, niveau, liste, choix, enCours, echapper: e }) {
  const { x, file, chiffres: c } = choisir(liste, choix);
  const choixSaison = liste.length ? `<label class="pr-saison"><small>Saison</small><select id="pr-saison">${liste.map((y) => `<option value="${y.saison}"${y === x ? ' selected' : ''}>${e(nomSaison(y.saison, y.nom))} · ${codeSaison(y.saison)}${y.saison === enCours ? ' (en cours)' : ''}</option>`).join('')}</select></label>` : '';
  const tete = `<div class="r6-tete"><div><h2>${e(pseudo)}</h2><small class="discret">${sousTitre}${niveau ? ` · Niveau ${niveau}` : ''}</small></div>${choixSaison}</div>`;
  if (!x) return tete;
  const duo = x.solo_duo, d = c.details, n = parties(c), rapide = !duo && !x.classe;
  const vieille = x === liste[0] && x.saison < enCours ? `<p class="pr-vieille">Pas encore de stats en ${e(nomSaison(enCours))} : voici ${e(nomSaison(x.saison, x.nom))}.</p>` : '';
  return `${tete}${vieille}
    <div class="pr-corps"><div class="pr-rangs${duo ? ' deux' : ''}">${carteRang(duo ? 'Flex' : 'Classée', x, x.saison, 'flex', file === 'flex', !!duo)}${duo ? carteRang('Solo/duo', duo, x.saison, 'solo_duo', file === 'solo_duo', true) : ''}</div>
    <div class="r6-tuiles${d ? ' toutes' : ''}">
      ${tuile('KD', c.morts ? (c.kills / c.morts).toFixed(2) : '–', `${c.kills} kills · ${c.morts} morts`)}
      ${tuile('Victoires', pct(c.victoires, n), `${n} partie${s(n)}${rapide ? ` rapide${s(n)}` : ''}`, `${c.victoires} gagnées, ${c.defaites} perdues${c.abandons ? `, ${c.abandons} abandonnées` : ''}`)}
      ${d ? `${tuile('Headshots', pct(d.headshots, c.kills), `${d.headshots} kills`)}
      ${tuile('Manches', pct(d.manches_gagnees, d.manches_gagnees + d.manches_perdues), `${d.manches_gagnees + d.manches_perdues} jouées`)}
      ${tuile('Premier sang', pct(d.premiers_sangs, d.premiers_sangs + d.premieres_morts), `${d.premiers_sangs} pour, ${d.premieres_morts} contre`, 'Premiers duels de la manche gagnés')}
      ${tuile('Clutchs', d.clutchs, `${pct(d.clutchs, d.clutchs + d.clutchs_perdus)} réussis${d.aces ? ` · ${d.aces} ace${s(d.aces)}` : ''}`, 'Manches gagnées seul contre un ou plusieurs')}` : ''}
    </div></div>`;
}

/** Tableau des saisons ; une ligne par classement, un clic ouvre la saison dans le profil */
export function saisonsHtml(liste, enCours, e) {
  const ligne = (x, r, file) => `<button class="r6-saison" data-saison="${x.saison}" data-file="${file}"><span class="pr-nom"><b>${e(nomSaison(x.saison, x.nom))}</b><small>${codeSaison(x.saison)}${x.solo_duo ? (file === 'flex' ? ' · Flex' : ' · Solo/duo') : ''}${x.saison === enCours ? ' · en cours' : ''}</small></span>
    <span class="r6-rang">${logoPlace(r, x.saison, 23)}</span><span class="r6-rang">${logoRang(r.pic_saison, x.saison, 23)}</span>
    <span>${r.morts ? (r.kills / r.morts).toFixed(2) : '–'}</span><span>${pct(r.victoires, parties(r))}</span><span>${parties(r)}</span></button>`;
  const legende = (x, r) => `<div class="r6-saison"><span class="pr-nom"><b>${e(nomSaison(x.saison, x.nom))}</b><small>${codeSaison(x.saison)} · Légende</small></span>
    <span class="r6-rang">${texteLegende(r)}</span><span class="r6-rang">${r.details?.pic_points || r.points} points</span>
    <span>${r.morts ? (r.kills / r.morts).toFixed(2) : '–'}</span><span>${pct(r.victoires, parties(r))}</span><span>${parties(r)}</span></div>`;
  return `<h2>Saisons</h2><div class="r6-saison entete"><span>Saison</span><span>Rang</span><span>Pic</span><span>KD</span><span>Victoires</span><span>Parties</span></div>
    ${liste.map((x) => ligne(x, x, 'flex') + (x.solo_duo ? ligne(x, x.solo_duo, 'solo_duo') : '') + (x.legende ? legende(x, x.legende) : '')).join('')}`;
}
