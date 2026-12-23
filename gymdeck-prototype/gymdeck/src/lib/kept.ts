import type { PlayerState } from "./game";
import type { SyncInfo } from "./sync";

/**
 * Parties mises de côté sur ce téléphone, une par compte : celles qui n'ont pas pu être envoyées en ligne avant
 * une déconnexion ou un changement de compte. Elles sont reprises quand le joueur se reconnecte ici.
 */
export interface Kept { player: PlayerState; sync: SyncInfo }

const KEY = "gymdeck:kept:v1";

function all(): Record<string, Kept> {
  try { const raw = localStorage.getItem(KEY); return raw ? (JSON.parse(raw) as Record<string, Kept>) : {}; } catch { return {}; }
}
function write(k: Record<string, Kept>) {
  try { if (Object.keys(k).length) localStorage.setItem(KEY, JSON.stringify(k)); else localStorage.removeItem(KEY); } catch { /* stockage indisponible */ }
}

export function keepAside(k: Kept) { write({ ...all(), [k.sync.userId]: k }); }
export const readKept = (userId: string): Kept | null => all()[userId] ?? null;
export function dropKept(userId: string) { const k = all(); delete k[userId]; write(k); }
