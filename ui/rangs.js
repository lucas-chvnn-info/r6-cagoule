// Logos des rangs de R6 selon la saison :
//   rangs/r3     Ranked 3.0 (Y11S2 = saison 42, juin 2026, et après) : 40 rangs, Champion en 5 divisions
//   rangs/r2     Ranked 2.0 (saisons 28 à 41) : 36 = Champion          } logos officiels d'Ubisoft,
//   rangs/ancien ancien classement (avant la saison 28) : 25 = Champion } via dragon6-assets (CC BY 4.0)
const PALIERS = ['Cuivre', 'Bronze', 'Argent', 'Or', 'Platine', 'Émeraude', 'Diamant', 'Champion'];
const SAISON_RANKED_3 = 42; // Y9S3 = 35 → Y11S2 = 42

function serieRang(id, saison) {
  if (id > 36 || !saison || saison >= SAISON_RANKED_3) return 'r3';
  return saison >= 28 ? 'r2' : 'ancien';
}

// Nom d'un rang (identifiant 0 à 40)
function nomRang(id, saison = 0) {
  if (!id) return 'Non classé';
  if (id === 36 && serieRang(id, saison) === 'r2') return 'Champion';
  return `${PALIERS[Math.min(7, Math.floor((id - 1) / 5))]} ${5 - ((id - 1) % 5)}`;
}

// Place dans le classement des Champions. Depuis le Ranked 3.0 (saison 42), seul Champion 1 en a une ; avant, tout
// Champion pouvait en avoir une, écrite sur son logo. Vérifié sur les vraies saisons d'un joueur pro.
function placeChampion(r, saison) {
  if (!(r?.place > 0)) return 0;
  const champion = saison >= SAISON_RANKED_3 ? r.rang === 40 : saison >= 28 ? r.rang === 36 : r.rang === 25;
  return champion ? r.place : 0;
}

// Division Légende : « Légende #12 », ou « Légende » si la place n'est pas connue ; vide pour les autres
function texteLegende(l) {
  return l ? `<b class="legende" title="Division Légende : ${l.points} points">Légende${l.place > 0 ? ` #${l.place.toLocaleString('fr-CH')}` : ''}</b>` : '';
}

// Logo d'un classement : le numéro d'un Champion prend la place de l'étoile, dans l'image
function logoPlace(r, saison, taille = 22) {
  const p = placeChampion(r, saison);
  if (!p) return logoRang(r.rang, saison, taille);
  const police = Math.max(8, Math.round(taille * (p > 999 ? 0.27 : 0.32)));
  return `<span class="logo-place${saison >= SAISON_RANKED_3 ? ' r3' : ''}" title="${nomRang(r.rang, saison)} · n° ${p} du classement">${logoRang(r.rang, saison, taille).replace(/ title="[^"]*"/, '')}<b style="font-size:${police}px">${p}</b></span>`;
}

// Logo d'un rang ; `taille` = largeur visée en pixels (la hauteur suit)
function logoRang(id, saison = 0, taille = 22) {
  const serie = id ? serieRang(id, saison) : 'r2';
  const fichier = serie === 'ancien' ? Math.min(id, 25) : serie === 'r2' ? Math.min(id, 36) : id;
  return `<img class="logo-rang" src="rangs/${serie}/${fichier}.webp" alt="${nomRang(id, saison)}" title="${nomRang(id, saison)}" style="height:${Math.round(taille * 1.2)}px;width:auto">`;
}
