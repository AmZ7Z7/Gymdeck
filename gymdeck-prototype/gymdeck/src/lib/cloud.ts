import type { PlayerState } from "./game";
import { recoveryRedirect } from "./recovery";

/**
 * Comptes et sauvegarde en ligne (Supabase).
 * Tant que NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_ANON_KEY ne sont pas renseignées dans Vercel,
 * `cloudEnabled` vaut false : l'appli tourne en « mode test » sur l'appareil, sans serveur.
 * La clé « anon » est publique par conception ; la sécurité vient des règles RLS (supabase/schema.sql).
 */

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const cloudEnabled = Boolean(URL && KEY);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let clientPromise: Promise<any> | null = null;
function client() {
  if (!cloudEnabled) throw new Error("Supabase non configuré");
  clientPromise ??= import("@supabase/supabase-js").then(({ createClient }) =>
    createClient(URL!, KEY!, { auth: { persistSession: true, autoRefreshToken: true }, global: { fetch: timedFetch } }))
    // module pas encore téléchargé et pas de réseau : on réessaiera au prochain appel
    .catch((e) => { clientPromise = null; throw e; });
  return clientPromise;
}

/** Réseau « accroché » mais qui ne répond pas : on abandonne au bout de 20 s, l'envoi sera retenté. */
const TIMEOUT_MS = 20000;
async function timedFetch(input: RequestInfo | globalThis.URL, init?: RequestInit): Promise<Response> {
  const ctl = new AbortController();
  const outer = init?.signal;
  if (outer?.aborted) ctl.abort();
  else outer?.addEventListener("abort", () => ctl.abort(), { once: true });
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try { return await fetch(input, { ...init, signal: ctl.signal }); } finally { clearTimeout(t); }
}

/**
 * Client avec une session valable pour ce joueur, sinon erreur. Sans ce contrôle, Supabase répondrait « aucune
 * sauvegarde » à une demande non connectée, et on croirait à tort que le compte est vide.
 */
async function clientFor(userId: string) {
  const c = await client();
  const { data } = await c.auth.getSession();
  if (data.session?.user?.id !== userId) throw new Error("Session indisponible");
  return c;
}

export interface CloudUser { id: string; email: string; name?: string }
const toUser = (u: { id: string; email?: string | null; user_metadata?: { name?: string } } | null | undefined): CloudUser | null =>
  u ? { id: u.id, email: u.email ?? "", name: u.user_metadata?.name } : null;

export const OFFLINE_MSG = "Connexion au serveur impossible. Vérifie ta connexion.";

const frenchError = (m: string) => {
  const l = m.toLowerCase();
  if (l.includes("invalid login")) return "E-mail ou mot de passe incorrect.";
  if (l.includes("already registered") || l.includes("already been registered")) return "Un compte existe déjà avec cet e-mail.";
  if (l.includes("password") && l.includes("least")) return "Mot de passe trop court (8 caractères minimum).";
  if (l.includes("email not confirmed")) return "Confirme d'abord ton e-mail (clique sur le lien reçu).";
  if (["failed to fetch", "networkerror", "load failed", "fetch failed", "abort", "http 5"].some((x) => l.includes(x))) return OFFLINE_MSG;
  if (l.includes("different from the old")) return "Choisis un mot de passe différent de l’ancien.";
  if (l.includes("rate limit") || l.includes("security purposes")) return "Trop d'essais, réessaie dans quelques minutes.";
  if (l.includes("invalid") && l.includes("email")) return "Adresse e-mail invalide.";
  return m;
};

export type AuthResult = { ok: true; user: CloudUser | null; needsConfirm?: boolean } | { ok: false; error: string };

export async function cloudSignUp(email: string, password: string, name: string): Promise<AuthResult> {
  try {
    const c = await client();
    const { data, error } = await c.auth.signUp({ email, password, options: { data: { name } } });
    if (error) return { ok: false, error: frenchError(error.message) };
    return { ok: true, user: toUser(data.user), needsConfirm: !data.session };
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "Erreur réseau." }; }
}

export async function cloudSignIn(email: string, password: string): Promise<AuthResult> {
  try {
    const c = await client();
    const { data, error } = await c.auth.signInWithPassword({ email, password });
    if (error) return { ok: false, error: frenchError(error.message) };
    return { ok: true, user: toUser(data.user) };
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "Erreur réseau." }; }
}

/* ───────── Notifications : un abonnement par téléphone (table push_subscriptions) ───────── */

export interface PushPrefs { session: boolean; grading: boolean; streak: boolean }
export interface PushSub { endpoint: string; p256dh: string; auth: string }

/** Enregistre (ou met à jour) l'abonnement de ce téléphone pour le joueur connecté. */
export async function cloudSavePush(sub: PushSub, prefs: PushPrefs): Promise<string | null> {
  try {
    const c = await client();
    const { data } = await c.auth.getUser();
    if (!data.user) return "Connecte-toi d’abord.";
    const { error } = await c.from("push_subscriptions").upsert(
      { ...sub, user_id: data.user.id, prefs, updated_at: new Date().toISOString() },
      { onConflict: "endpoint" },
    );
    return error ? frenchError(error.message) : null;
  } catch (e) { return e instanceof Error ? e.message : "Erreur réseau."; }
}

export async function cloudLoadPushPrefs(endpoint: string): Promise<PushPrefs | null> {
  try {
    const { data } = await (await client()).from("push_subscriptions").select("prefs").eq("endpoint", endpoint).maybeSingle();
    return data ? (data.prefs as PushPrefs) : null;
  } catch { return null; }
}

export async function cloudUpdatePushPrefs(endpoint: string, prefs: PushPrefs): Promise<string | null> {
  try {
    const { error } = await (await client()).from("push_subscriptions").update({ prefs, updated_at: new Date().toISOString() }).eq("endpoint", endpoint);
    return error ? frenchError(error.message) : null;
  } catch (e) { return e instanceof Error ? e.message : "Erreur réseau."; }
}

export async function cloudDeletePush(endpoint: string) {
  try { await (await client()).from("push_subscriptions").delete().eq("endpoint", endpoint); } catch { /* ignoré */ }
}

/** Supprime définitivement le compte connecté et sa sauvegarde (fonction delete_my_account de supabase/schema.sql). */
export async function cloudDeleteAccount(): Promise<string | null> {
  try {
    const c = await client();
    const { error } = await c.rpc("delete_my_account");
    if (error) return frenchError(error.message);
    await c.auth.signOut();
    return null;
  } catch (e) { return e instanceof Error ? e.message : "Erreur réseau."; }
}

export async function cloudSignOut() { try { await (await client()).auth.signOut(); } catch { /* ignoré */ } }

export async function cloudResetPassword(email: string): Promise<string | null> {
  try {
    const { error } = await (await client()).auth.resetPasswordForEmail(email, { redirectTo: recoveryRedirect(window.location.origin) });
    return error ? frenchError(error.message) : null;
  } catch (e) { return e instanceof Error ? e.message : "Erreur réseau."; }
}

/**
 * État de la session :
 * - « ok » : le serveur la reconnaît ;
 * - « ended » : elle n'existe plus (le serveur l'a confirmé, ou il n'y en a aucune sur ce téléphone) ;
 * - « unreachable » : pas de réseau ou serveur en panne. On ne sait pas, donc on ne déconnecte surtout pas.
 */
export type SessionState = { status: "ok"; user: CloudUser } | { status: "ended" } | { status: "unreachable" };

/** Réponses de Supabase qui veulent dire « cette session est finie ». Tout le reste est traité comme une panne. */
const ENDED_CODES = new Set([
  "refresh_token_not_found", "refresh_token_already_used", "session_not_found", "session_expired", "user_not_found", "user_banned",
]);
export const sessionEnded = (e: { name?: string; code?: string; message?: string } | null | undefined): boolean =>
  !!e && (e.name === "AuthSessionMissingError" || ENDED_CODES.has(e.code ?? "") || /invalid refresh token/i.test(e.message ?? ""));

export async function cloudSession(): Promise<SessionState> {
  try {
    const { data, error } = await (await client()).auth.getUser();
    const user = toUser(data?.user);
    if (user) return { status: "ok", user };
    return { status: sessionEnded(error) ? "ended" : "unreachable" };
  } catch { return { status: "unreachable" }; }
}

/** Ouvre la session portée par le lien « mot de passe oublié » (l'adresse est lue par le client Supabase à son démarrage). */
export async function cloudOpenRecovery(): Promise<SessionState> {
  try {
    const { error } = await (await client()).auth.initialize();
    if (error) return { status: error.name === "AuthRetryableFetchError" ? "unreachable" : "ended" };
  } catch { return { status: "unreachable" }; }
  return cloudSession();
}

/** Change le mot de passe du compte connecté. « ended » : le lien n'est plus valable. */
export async function cloudUpdatePassword(password: string): Promise<string | "ended" | null> {
  try {
    const { error } = await (await client()).auth.updateUser({ password });
    if (!error) return null;
    return sessionEnded(error) ? "ended" : frenchError(error.message);
  } catch (e) { return e instanceof Error ? frenchError(e.message) : "Erreur réseau."; }
}

/** Copie en ligne (null : aucune ; undefined : serveur injoignable). */
export async function cloudLoad(userId: string): Promise<{ state: PlayerState; updatedAt: string } | null | undefined> {
  try {
    const { data, error } = await (await clientFor(userId)).from("player_saves").select("state, updated_at").eq("user_id", userId).maybeSingle();
    if (error) return undefined;
    return data ? { state: data.state as PlayerState, updatedAt: data.updated_at as string } : null;
  } catch { return undefined; }
}

/** Date de la copie en ligne (null : aucune copie ; undefined : serveur injoignable). */
export async function cloudStamp(userId: string): Promise<string | null | undefined> {
  try {
    const { data, error } = await (await clientFor(userId)).from("player_saves").select("updated_at").eq("user_id", userId).maybeSingle();
    if (error) return undefined;
    return data ? (data.updated_at as string) : null;
  } catch { return undefined; }
}

/** `conflict` : un autre appareil a enregistré entre-temps, rien n'a été écrasé. */
export type SaveResult = { ok: true; updatedAt: string } | { ok: false; conflict: boolean };

/**
 * Enregistre la partie en ligne SEULEMENT si la copie en ligne est toujours celle vue en dernier (`base`).
 * `base` null : première sauvegarde du compte (refusée si une copie existe déjà).
 * `stamp` : date posée sur cet envoi, gardée par l'appelant pour le reconnaître si la réponse se perd.
 */
export async function cloudSave(userId: string, state: PlayerState, base: string | null, stamp: string): Promise<SaveResult> {
  try {
    const c = await clientFor(userId);
    const row = { user_id: userId, name: state.name ?? null, state, updated_at: stamp };
    if (base === null) {
      const { data, error } = await c.from("player_saves").insert(row).select("updated_at").single();
      if (error) return { ok: false, conflict: error.code === "23505" }; // 23505 : la ligne existe déjà
      return { ok: true, updatedAt: data.updated_at as string };
    }
    const { data, error } = await c.from("player_saves").update(row).eq("user_id", userId).eq("updated_at", base).select("updated_at");
    if (error) return { ok: false, conflict: false };
    if (!data?.length) return { ok: false, conflict: true };
    return { ok: true, updatedAt: data[0].updated_at as string };
  } catch { return { ok: false, conflict: false }; }
}
