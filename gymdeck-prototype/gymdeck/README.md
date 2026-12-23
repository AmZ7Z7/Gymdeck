# GymDeck

Ta séance, ton booster. Le jeu de cartes à collectionner de la muscu : chaque séance validée rapporte un booster de 5 cartes.
En ligne sur [gymdeck.fr](https://gymdeck.fr) · démo sans compte sur [gymdeck.fr/demo](https://gymdeck.fr/demo).

## Ce qui est en place
- **Boosters** : 5 cartes, taux affichés, garanties (au moins une R, UR au 12e booster, LR au 150e), booster de séance un peu meilleur, booster de série tous les 7 jours.
- **Collection** : 32 exercices × 6 raretés (C, R, SR, SSR, UR, LR), extensions par groupe musculaire, doublons recyclés en GC et en éclats pour la **Forge** (fabriquer la carte de son choix).
- **Effets de rareté** : aucun effet de C à SR, puis lumière en crescendo de SSR à LR (cadre, halo, éclats), sans jamais colorer l'illustration.
- **Deck** de 5 cartes, une par exercice, passifs UR / LR appliqués à tout le deck.
- **Combats** : 5 manches (une carte + une posture Force / Technique / Garde), capacités par groupe, 5 duels par jour + 2 avec la séance, défense automatique, duels amicaux, classement mensuel.
- **Progression** : missions du jour et de la semaine, séries, succès, calendrier, rappels, passe de saison mensuel (30 paliers), défi communautaire.
- **Marché** aux enchères, amis, vitrine, échanges, images de partage (tirage, victoire, série).
- **Atelier de Basile** : expertise des cartes (note de 1 à 10, 24 h), réexamen pour tenter +1 point.
- **Comptes en ligne** (Supabase) avec sauvegarde sur plusieurs appareils, booster gratuit sans compte, **mode démo** sur `/demo` (partie avancée, rien n'est envoyé en ligne).
- Les joueurs du Marché, les amis et les adversaires sont encore simulés.

## Où se trouve quoi
- `src/lib/config.ts` : toutes les règles et tous les chiffres (taux, prix, récompenses). Un seul endroit à modifier pour équilibrer.
- `src/lib/` : la logique du jeu, sans affichage, entièrement testée (`tests/`).
- `src/screens/` : les écrans ; `src/components/` : les éléments réutilisés (carte, fenêtres, combat…).
- `src/app/globals.css` et `src/app/card-fx.css` : l'apparence ; les effets des cartes sont dans `card-fx.css`.
- `public/assets/` : les visuels (cadres, illustrations, Basile, médailles…).
- `supabase/` : la base de données et l'envoi des notifications (voir `LISEZ-MOI-SUPABASE.md` et `LISEZ-MOI-NOTIFICATIONS.md`).

## Commandes
```
npm install
npm run dev         # le site en local : http://localhost:3000
npm test            # les 127 tests des règles du jeu
npm run typecheck   # vérifie le code (types et code inutilisé)
npm run build       # construit le site comme sur Vercel
npm run simulate    # simule des millions de tirages pour vérifier les taux
npm run captures    # captures téléphone + ordinateur de l'accueil (dossier captures/)
npm run contraste   # vérifie la lisibilité des textes (contraste AA)
```
Pages utiles en local : `/demo` (partie avancée), `/test-cartes` (les 6 raretés et l'ouverture).

## Mise en ligne (Vercel)
Le dépôt GitHub est relié à Vercel (dossier racine : `gymdeck-prototype/gymdeck`).
Chaque branche envoyée sur GitHub a son aperçu ; `main` est le site en ligne.
Variables d'environnement : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (clé publique uniquement),
`NEXT_PUBLIC_VAPID_PUBLIC_KEY` (notifications), `NEXT_PUBLIC_HIDE_TEST_TOOLS=1` (cache la fiole des outils de test),
`NEXT_PUBLIC_TEST_TOOLS_USERS` (comptes qui gardent la fiole).



## Limite actuelle
Les tirages, notes et duels sont calculés dans le navigateur. Pour empêcher toute triche, les mêmes règles passeront plus tard côté serveur (Supabase).
