/**
 * Sauvegarde en ligne sur plusieurs appareils : quelle copie garder ?
 * Le téléphone garde sa propre copie de la partie (localStorage). La copie en ligne (Supabase) porte une date
 * `updated_at`, posée à chaque enregistrement. On retient la date en ligne vue en dernier (`base`) :
 * - si la date en ligne n'a pas bougé depuis, personne d'autre n'a joué : la copie du téléphone est la bonne ;
 * - si elle a bougé, un autre appareil a enregistré : on ne doit jamais l'écraser avec une copie plus ancienne.
 */

export interface SyncInfo {
  /** Compte auquel appartient la copie du téléphone. */
  userId: string;
  /** Date `updated_at` de la copie en ligne vue en dernier (null : rien d'enregistré en ligne). */
  base: string | null;
  /** Vrai si la copie du téléphone a des changements pas encore enregistrés en ligne. */
  dirty: boolean;
  /** Heure (ms) du dernier changement sur ce téléphone. */
  savedAt: number;
  /**
   * Vrai si le JOUEUR a joué depuis le dernier envoi ; faux si seuls des changements automatiques attendent
   * (le Marché qui avance, le passage à minuit). Absent sur les anciennes sauvegardes : on suppose qu'il a joué.
   */
  played?: boolean;
  /** Date posée sur un envoi dont on n'a pas eu la réponse (réseau coupé au milieu) : il est peut-être bien arrivé. */
  sent?: string;
}

/** Vrai si la copie du téléphone contient une progression du joueur pas encore en ligne. */
export const hasUnsentPlay = (s: SyncInfo | null): boolean => !!s && s.dirty && s.played !== false;

/** Suivi après un changement de la partie : `auto` pour un changement que le joueur n'a pas fait lui-même. */
export function afterChange(s: SyncInfo, auto: boolean, now: number): SyncInfo {
  return { ...s, dirty: true, played: auto ? s.played ?? s.dirty : true, savedAt: auto ? s.savedAt : now };
}

/** La copie en ligne est notre propre envoi, dont la réponse s'est perdue : ce n'est pas un autre appareil. */
export const isOwnSave = (s: SyncInfo | null, cloudUpdatedAt: string | null): boolean =>
  !!s?.sent && !!cloudUpdatedAt && Date.parse(s.sent) === Date.parse(cloudUpdatedAt);

/**
 * Que faire de la copie du téléphone face à celle en ligne ?
 * « ask » : le joueur a joué ici ET un autre appareil a enregistré. On ne tranche jamais à sa place.
 */
export function resolveCopies(local: SyncInfo | null, userId: string, cloudUpdatedAt: string | null): "local" | "cloud" | "ask" {
  if (local && local.userId === userId && cloudUpdatedAt && local.base !== cloudUpdatedAt && !isOwnSave(local, cloudUpdatedAt)) {
    return hasUnsentPlay(local) ? "ask" : "cloud";
  }
  if (local && local.userId === userId && isOwnSave(local, cloudUpdatedAt)) return "local";
  return startupChoice(local, userId, cloudUpdatedAt);
}

/**
 * Joueur touché par l'ancien bug hors ligne : son compte a disparu du téléphone, mais le suivi de la sauvegarde
 * est resté. Ce qu'il a joué ensuite n'a pas été noté : on considère que sa partie est à envoyer.
 */
export const recoverLostAccount = (s: SyncInfo): SyncInfo => ({ ...s, dirty: true, played: true });

/**
 * Au démarrage : garder la copie du téléphone (« local ») ou reprendre celle en ligne (« cloud ») ?
 * `cloudUpdatedAt` est null quand le compte n'a encore rien enregistré en ligne.
 */
export function startupChoice(local: SyncInfo | null, userId: string, cloudUpdatedAt: string | null): "local" | "cloud" {
  if (!cloudUpdatedAt) return "local";
  // copie du téléphone inconnue ou d'un autre compte : la copie en ligne fait foi
  if (!local || local.userId !== userId) return "cloud";
  // personne n'a enregistré depuis notre dernier passage
  if (local.base === cloudUpdatedAt) return "local";
  // un autre appareil a enregistré et ce téléphone n'a rien de neuf
  if (!local.dirty) return "cloud";
  // les deux ont changé : la plus récente gagne
  return local.savedAt > Date.parse(cloudUpdatedAt) ? "local" : "cloud";
}

/** Vrai si un autre appareil a enregistré depuis notre dernier passage. */
export const changedElsewhere = (info: Pick<SyncInfo, "base">, cloudUpdatedAt: string | null | undefined) =>
  !!cloudUpdatedAt && cloudUpdatedAt !== info.base;
