"use client";

import { useEffect, useState } from "react";

/**
 * Mode développeur : 5 touches rapides sur « Version … » (Profil) font apparaître la fiole des outils de test.
 * Jamais sur le vrai site (gymdeck.fr) : seulement sur les aperçus Vercel et sur l'ordinateur de développement.
 */
const PROD_BUILD = process.env.NEXT_PUBLIC_VERCEL_ENV === "production";

/** Double sécurité : refusé si le site est construit pour la production OU s'il est ouvert sur gymdeck.fr. */
export function devAllowed(): boolean {
  if (PROD_BUILD || typeof window === "undefined") return false;
  return !/(^|\.)gymdeck\.fr$/i.test(window.location.hostname);
}

const KEY = "gymdeck:dev";
const EVT = "gymdeck:dev-change";

function read(): boolean {
  if (!devAllowed()) return false;
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

export function setDevMode(on: boolean) {
  if (!devAllowed()) return;
  try { if (on) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY); } catch { /* stockage bloqué */ }
  window.dispatchEvent(new Event(EVT));
}

/** Vrai quand le mode développeur est activé sur cet appareil. */
export function useDevMode(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const sync = () => setOn(read());
    sync();
    window.addEventListener(EVT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(EVT, sync); window.removeEventListener("storage", sync); };
  }, []);
  return on;
}

/** Compte les touches : 5 touches en moins de 2 s inversent le mode. Renvoie le nouvel état, ou null si rien n'a changé. */
export function makeTapCounter(now: () => number = Date.now) {
  let taps: number[] = [];
  return (): boolean | null => {
    if (!devAllowed()) return null;
    const t = now();
    taps = [...taps.filter((x) => t - x < 2000), t];
    if (taps.length < 5) return null;
    taps = [];
    const next = !read();
    setDevMode(next);
    return next;
  };
}
