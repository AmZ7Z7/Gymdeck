/**
 * Retour du lien « mot de passe oublié » reçu par e-mail.
 * Supabase ramène sur GymDeck avec un jeton dans l'adresse (après le #), ou avec une erreur si le lien est expiré
 * ou a déjà servi. Le repère `?motdepasse=1` permet de reconnaître ce retour dans tous les cas.
 */
export const RECOVERY_PARAM = "motdepasse";
export const recoveryRedirect = (origin: string) => `${origin}/?${RECOVERY_PARAM}=1`;

/** « link » : lien valable à vérifier ; « expired » : lien refusé ; « resume » : page rechargée pendant la saisie ; null : rien à voir. */
export function recoveryLink(search: string, hash: string): "link" | "expired" | "resume" | null {
  const h = new URLSearchParams(hash.replace(/^#/, ""));
  const q = new URLSearchParams(search);
  if (h.get("type") === "recovery" && h.get("access_token")) return "link";
  if (!q.has(RECOVERY_PARAM)) return null;
  return h.has("error") || h.has("error_code") || q.has("error") || q.has("error_code") ? "expired" : "resume";
}

export const MIN_PASSWORD = 8;
/** Contrôle avant l'envoi : message d'erreur ou null. */
export function checkNewPassword(a: string, b: string): string | null {
  if (a.length < MIN_PASSWORD) return `Mot de passe : ${MIN_PASSWORD} caractères minimum.`;
  if (a !== b) return "Les deux mots de passe ne sont pas identiques.";
  return null;
}
