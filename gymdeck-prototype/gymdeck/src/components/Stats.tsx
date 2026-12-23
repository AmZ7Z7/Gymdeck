"use client";

import { Analytics } from "@vercel/analytics/next";

/** Statistiques de visite Vercel (sans cookie). La fin de l'adresse (#…) n'est jamais envoyée : elle peut contenir le jeton d'un lien reçu par e-mail. */
export function Stats() {
  return <Analytics beforeSend={(e) => ({ ...e, url: e.url.split("#")[0]! })} />;
}
