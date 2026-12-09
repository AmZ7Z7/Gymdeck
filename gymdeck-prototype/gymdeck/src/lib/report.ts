import { LEGAL } from "./legal";

/** Version en ligne (fournie par Vercel), ou « local » sur l'ordinateur de développement. */
export const APP_VERSION = (process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ?? "local").slice(0, 7);

/**
 * Lien « Signaler un problème » : ouvre l'appli e-mail avec un message prérempli.
 * Il contient seulement des informations techniques utiles (version, appareil, écran) : rien sur le compte.
 */
export function reportMailto(where: string): string {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "?";
  const screen = typeof window !== "undefined" ? `${window.innerWidth} × ${window.innerHeight}` : "?";
  const body = [
    "Bonjour,",
    "",
    "Ce qui s’est passé :",
    "",
    "Ce que j’ai fait juste avant :",
    "",
    "(Une capture d’écran aide beaucoup.)",
    "",
    "— Infos techniques, à laisser —",
    `Version : ${APP_VERSION}`,
    `Écran : ${where}`,
    `Taille : ${screen}`,
    `Appareil : ${ua}`,
  ].join("\n");
  return `mailto:${LEGAL.email}?subject=${encodeURIComponent("GymDeck : un problème")}&body=${encodeURIComponent(body)}`;
}
