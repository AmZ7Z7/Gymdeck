/**
 * Nouveautés montrées aux joueurs après une mise à jour (une seule fois, sur chaque appareil).
 * Pour annoncer une mise à jour : ajouter une entrée EN HAUT de la liste, avec un nouvel `id`.
 */
export interface NewsEntry { id: string; date: string; title: string; items: string[] }

export const NEWS: NewsEntry[] = [
  {
    id: "2026-12-ouverture",
    date: "décembre 2026",
    title: "Des ouvertures plus spectaculaires",
    items: [
      "Plus de cartes rares : 2 % d’UR et 0,5 % de LR par carte (taux à voir dans Profil → Taux de drop).",
      "Nouveaux visuels : lettres d’or et poussière dorée sur les UR, aurore et lettres chromées sur les LR.",
      "Nouveaux sons, enregistrés : cartes, papier, jetons, chocs.",
      "Déchire ton booster du bout du doigt, en glissant le long du haut du paquet.",
      "Chaque carte brille en se retournant.",
      "Une UR laisse filtrer sa lumière dorée avant de se dévoiler, une LR se fissure avant d’exploser. Touche l’écran pour passer le suspense.",
      "Sans réseau, GymDeck s’ouvre quand même : ta partie reste sur ton téléphone.",
      "Un souci ? Profil → Signaler un problème.",
    ],
  },
];

const KEY = "gymdeck:news-seen";

/** Dernière nouveauté pas encore vue sur cet appareil (ou null). */
export function unseenNews(): NewsEntry | null {
  const latest = NEWS[0];
  if (!latest) return null;
  try { return localStorage.getItem(KEY) === latest.id ? null : latest; } catch { return null; }
}

/** Marque les nouveautés comme vues (aussi à la fin du tutoriel : un nouveau joueur n'a rien à « rattraper »). */
export function markNewsSeen() {
  const latest = NEWS[0];
  if (!latest) return;
  try { localStorage.setItem(KEY, latest.id); } catch { /* ignoré */ }
}
