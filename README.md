# R6 Cagoule

<img src="ui/icone.png" width="96" align="right" alt="">

Clips, tracker et parties en 3D pour Rainbow Six Siege, sur Windows. Gratuit, pour moi et mes potes.

- **Clips** : une touche garde les 30 dernières secondes à 3 minutes, et les multi-kills se gardent tout seuls. Lecteur avec découpe, format vertical, best of automatique, partage par lien et Discord.
- **Tracker** : rang, pic, KD, victoires, saisons, duos, opérateurs et maps, d'après tes parties et les stats publiques d'Ubisoft.
- **Parties en 3D** : revois chaque manche sur la vraie map, étage par étage, avec les tirs, les gadgets et les dégâts.
- **Coach** : la map à bannir, l'endroit où tu meurs trop souvent, ton impact dans les manches.
- **En jeu** : tableau de la partie avec Ctrl+X, dégâts infligés et reçus à la fin de chaque manche.
- **Trophées** en 3D.

Tout vient des fichiers « Match Replay » que le jeu écrit lui-même sur ton PC. R6 Cagoule ne touche ni au jeu, ni à sa mémoire, et n'installe aucun pilote.

## Installer

Télécharge `R6.Cagoule_x.y.z_x64-setup.exe` dans la [dernière version](https://github.com/lucas-chvnn-info/r6-cagoule/releases/latest). Windows SmartScreen prévient que l'éditeur est inconnu (l'app n'est pas signée) : « Informations complémentaires » → « Exécuter quand même ». Les mises à jour s'installent ensuite toutes seules.

Tu avais FPS Cagoule ? Tes clips, tes parties et tes réglages sont repris au premier lancement, en copie.

Dans Rainbow Six, active **Options → Général → Match Replay**.

## Léger en arrière-plan

L'app est écrite avec [Tauri](https://tauri.app) (Rust). Fenêtre fermée, il ne reste qu'un petit programme natif ; l'interface et la 3D n'existent que quand la fenêtre est ouverte. Elle affiche sa propre consommation en bas du menu.

## Confidentialité

Aucune télémétrie. Voir [ce qui passe par Internet](CONFIDENTIALITE.md).

## Développement

- `npm test` : tests de l'interface (Node).
- `cargo test --manifest-path src-tauri/Cargo.toml` : tests Rust (sous Windows).
- Publier : changer la version dans `package.json`, `src-tauri/Cargo.toml` et `src-tauri/tauri.conf.json`, puis pousser un tag `vX.Y.Z`. GitHub Actions compile l'installateur et publie la version.

R6 Cagoule n'est ni fait, ni approuvé par Ubisoft. Rainbow Six Siege est une marque d'Ubisoft Entertainment.
