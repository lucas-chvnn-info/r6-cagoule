# Confidentialité

R6 Cagoule n'envoie ni télémétrie, ni statistiques d'utilisation. Tes parties, tes clips et tes réglages restent sur ton PC.

L'app se connecte à Internet seulement pour ceci :

- **Mises à jour** : cherche une nouvelle version sur `github.com/lucas-chvnn-info/r6-cagoule` (se coupe dans les réglages).
- **Enregistreur de clips** (coupé au départ) : FFmpeg est téléchargé une fois depuis `github.com/GyanD/codexffmpeg`, et son empreinte SHA-256 est vérifiée.
- **Tracker** : les pseudos et identifiants Ubisoft de tes comptes, de tes coéquipiers fréquents, des joueurs que tu cherches et, avec Deck Cagoule, des joueurs de ta partie sont envoyés au serveur de stats `r6.lucas-chvnn.ch`, qui renvoie leurs rangs et stats publics. Avec ton propre compte Ubisoft (facultatif), la demande part directement chez Ubisoft ; tes identifiants restent dans le Gestionnaire d'identification de Windows.
- **Partage d'un clip** (à régler toi-même) : le clip est copié dans le dossier que tu as choisi. Avec un webhook Discord, son titre et son lien y sont postés.
- **Sauvegarde des réglages** (coupée au départ) : réglages et liste de jeux chiffrés sur ton PC (AES-256-GCM, avec un code que toi seul as), puis gardés sur `r6.lucas-chvnn.ch`, qui ne peut pas les lire.
- **Images des jeux** : jaquettes absentes de ton PC, téléchargées une fois depuis Steam ou Epic. Seul le nom du jeu est envoyé.
- **Bouton Jouer** : lance le jeu avec Steam ou Ubisoft Connect. Le changement de compte Steam ne modifie que les fichiers de Steam sur ton PC.
