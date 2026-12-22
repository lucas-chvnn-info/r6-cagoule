// Nouveautés à annoncer après une mise à jour, versions sautées comprises.

const rang = (v) => v.split('.').map(Number);
const apres = (a, b) => { const x = rang(a), y = rang(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

/** `vue` : dernière version ouverte (null : inconnue, on n'annonce que l'actuelle). Les plus récentes d'abord, 5 au plus. */
export function nouveautesDepuis(toutes, vue, actuelle) {
  const versions = Object.keys(toutes).filter((v) => !apres(v, actuelle) && (vue ? apres(v, vue) : v === actuelle));
  return versions.sort((a, b) => (apres(a, b) ? -1 : 1)).flatMap((v) => toutes[v].map((e) => ({ ...e, version: v }))).slice(0, 5);
}
