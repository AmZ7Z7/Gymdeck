"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  autoDeck as autoDeckFn, buyBooster, craftCard as craftCardFn, newId, claimLogin, createAccount, discardCard, discardMany as discardManyFn,
  openPendingBooster, parisDay, setDeck as setDeckFn, setName as setNameFn, validateSession,
  type OwnedCard, type PendingBooster, type PlayerState,
} from "@/lib/game";
import { cancelAuction as cancelAuctionFn, emptyMarket, listCard as listCardFn, marketNow, placeBid, syncMarket, HOUR, type MarketState } from "@/lib/market";
import { secureRng } from "@/lib/rng";
import {
  claimAchievement as claimAchFn, claimMission as claimMissionFn, claimSeason as claimSeasonFn, claimSet as claimSetFn,
  claimStreak as claimStreakFn, claimPass as claimPassFn, claimChallenge as claimChallengeFn, addPassXp, toggleDeclaredDay, track, type EventKind, type Extra,
} from "@/lib/progress";
import {
  addFriend as addFriendFn, finalRank, normalizeState, proposeTrade, removeFriend as removeFriendFn, toggleShowcase as toggleShowcaseFn, botById, botDeck,
} from "@/lib/social";
import { deckPower, makeCard, revealOrder } from "@/lib/engine";
import { finishAll, gradedStats, revealGrading as revealGradingFn, submitGrading as submitGradingFn, submitUpgrade as submitUpgradeFn, type GradeReveal, type GradingJob } from "@/lib/grading";
import {
  beginDuel as beginDuelFn, duelsLeft as duelsLeftFn, equalize, findMatch, finishDuel, runDefenses,
  type Consigne, type DuelRecord, type Fight, type Opponent,
} from "@/lib/duel";
import {
  cloudDeleteAccount, cloudEnabled, cloudLoad, cloudOpenRecovery, cloudResetPassword, cloudSave, cloudSession, cloudSignIn, cloudSignOut, cloudSignUp, cloudStamp, cloudUpdatePassword, OFFLINE_MSG, type CloudUser,
} from "@/lib/cloud";
import { afterChange, changedElsewhere, isOwnSave, recoverLostAccount, resolveCopies, type SyncInfo } from "@/lib/sync";
import { sharedCell } from "@/lib/tabs";
import { recoveryLink } from "@/lib/recovery";
import { dropKept, keepAside, readKept } from "@/lib/kept";
import { disablePush } from "@/lib/push";
import { addGuestCards, loadGuest, saveGuest } from "@/lib/guest";
import { DEMO_MAX_AGE_MS, DEMO_STORAGE_KEY, demoState, isDemoPath } from "@/lib/demo";
import { DECK_SIZE, type BoosterKind, type MuscleGroup, type Rarity } from "@/lib/config";
import { sfx } from "@/lib/sound";

/** Accueil ouvert directement sur le formulaire d'inscription (lien « Créer un vrai compte » de la démo). */
export const SIGNUP_HASH = "inscription";

const STORAGE_KEY = "gymdeck:proto:v1";
const ACCOUNT_KEY = "gymdeck:account:v1";
const DEMO_AT_KEY = "gymdeck:demo:at";
const SYNC_KEY = "gymdeck:sync:v1";
const OTHER_DEVICE_MSG = "Ta partie a été mise à jour depuis un autre appareil.";

/** Compte connecté : « local » = mode test sans serveur ; « cloud » = Supabase. */
export interface Account { email: string; cloud: boolean; userId?: string; /** Mode démo (adresse /demo) : rien n'est envoyé en ligne. */ demo?: boolean }

/** Deux parties différentes pour le même compte : c'est au joueur de choisir. `updatedAt` : date de la copie en ligne. */
export interface CopyChoice { userId: string; remote: PlayerState; updatedAt: string; localAt: number }

/** Retour du lien « mot de passe oublié » : étape affichée. */
export interface Recovery { step: "loading" | "form" | "done" | "expired" | "offline"; email: string; user?: CloudUser }

/** Session d'ouverture : survit à la fermeture / au rechargement de la page. */
export interface OpeningSession {
  boosterId: string;
  kind: BoosterKind;
  phase: "closed" | "cards" | "summary";
  cardIds: string[];
  revealed: boolean[];
  index: number;
  /** Carte jamais possédée (exercice + rareté) avant ce booster. Absent sur les anciennes sauvegardes. */
  isNew?: boolean[];
  /** Garantie UR déclenchée par ce booster. */
  pityTriggered?: boolean;
  /** Booster invité, ouvert avant la création du compte. */
  guest?: boolean;
}

/** Attaques reçues pendant l'absence du joueur : elles sont simulées, on le dit. */
const defenseMessage = (d: { won: number; total: number; gc: number }) =>
  d.total === 1 ? (d.won ? `Attaque simulée : ton deck l’a repoussée, +${d.gc} GC` : "Attaque simulée : ton deck ne l’a pas repoussée")
    : d.won > 0 ? `Attaques simulées : ton deck en a repoussé ${d.won} sur ${d.total}, +${d.gc} GC` : `Attaques simulées : ton deck n’en a repoussé aucune sur ${d.total}`;

interface Persisted { player: PlayerState; opening: OpeningSession | null }

interface Game {
  ready: boolean;
  player: PlayerState;
  opening: OpeningSession | null;
  sessionDoneToday: boolean;
  loginDoneToday: boolean;
  toast: string | null;
  startOpening: (boosterId: string) => void;
  openNow: () => void;
  reveal: (i: number) => void;
  revealAll: () => void;
  finishOpening: () => void;
  setIndex: (i: number) => void;
  closeOpening: () => void;
  validate: () => string | null;
  claim: () => string | null;
  buy: () => { error: string } | { boosterId: string };
  discard: (cardId: string) => { gained: number; shards: number } | { error: string };
  discardMany: (ids: string[]) => { gained: number; shards: number; count: number } | { error: string };
  /** Forge : fabrique une carte choisie avec des éclats. */
  craft: (exerciseSlug: string, rarity: Rarity) => { card: OwnedCard } | { error: string };
  setName: (name: string) => string | null;
  setDeck: (ids: string[]) => string | null;
  autoDeck: () => string | null;
  /** Ajoute / retire / remplace une carte du deck. */
  toggleDeck: (cardId: string) => { ok: boolean; msg: string };
  deckCards: OwnedCard[];
  market: MarketState;
  /** Heure du marché (heure réelle + décalage de test). */
  marketClock: () => number;
  bid: (auctionId: string, amount: number) => string | null;
  listCard: (cardId: string, price: number, hours: number) => string | null;
  cancelAuction: (auctionId: string) => string | null;
  say: (msg: string) => void;
  /** Mode du serveur : false tant que Supabase n'est pas branché. */
  cloudEnabled: boolean;
  account: Account | null;
  extra: Extra;
  /** Jour de Paris courant (horloge du jeu). */
  day: string;
  /** Création / connexion : renvoie un message d'erreur, "confirm" (e-mail à confirmer) ou null. */
  signUp: (email: string, password: string, name: string) => Promise<string | null>;
  signIn: (email: string, password: string) => Promise<string | null>;
  resetPassword: (email: string) => Promise<string | null>;
  /** Écran « Nouveau mot de passe » (null le reste du temps). */
  recovery: Recovery | null;
  setNewPassword: (password: string) => Promise<string | null>;
  /** Mot de passe changé : entre dans le compte et retrouve la partie. */
  finishRecovery: () => Promise<string | null>;
  leaveRecovery: () => void;
  localStart: (email: string, name: string) => string | null;
  /** Se déconnecter. « unsent » : une partie pas encore envoyée, rien n'a été fait (rappeler avec `force` pour confirmer). */
  signOut: (force?: boolean) => Promise<"unsent" | null>;
  /** Deux parties à départager (null le reste du temps). */
  copyChoice: CopyChoice | null;
  chooseCopy: (keep: "local" | "cloud") => void;
  /** Session terminée par le serveur : e-mail du compte à reconnecter (la partie est gardée sur le téléphone). */
  reconnect: { email: string } | null;
  /** Supprime définitivement le compte (en ligne) ou la partie (mode test). Renvoie un message d'erreur ou null. */
  deleteAccount: () => Promise<string | null>;
  claimMission: (scope: "daily" | "weekly", id: string) => number | string;
  claimStreak: (days: number) => number | string;
  claimSet: (group: MuscleGroup, tier: string) => number | string;
  claimAchievement: (id: string) => number | string;
  claimSeason: () => number | string;
  addFriend: (code: string) => string | null;
  removeFriend: (botId: string) => void;
  toggleShowcase: (cardId: string) => string | null;
  trade: (botId: string, myCardId: string, offerIndex: number) => { error: string } | { gaveId: string; gotId: string };
  /** Lance l'ouverture du premier booster en stock (après la création du compte). */
  openFirstBooster: () => void;
  /** Le booster invité (sans compte) a déjà été ouvert sur ce navigateur. */
  guestUsed: boolean;
  /** Cartes du booster invité en attente d'un compte. */
  guestCards: number;
  /** Ouvre le booster gratuit sans compte (un seul par navigateur). */
  openGuestBooster: () => void;
  /** Mode démo (adresse /demo) : partie fictive, rien n'est envoyé en ligne. */
  demo: boolean;
  /** Quitte la démo (vers l'accueil, ou directement vers le formulaire d'inscription). */
  exitDemo: (toSignup?: boolean) => void;
  /** Remet la démo à son état de départ. */
  restartDemo: () => void;
  finishTutorial: () => void;
  setReminder: (r: Extra["reminder"]) => void;
  /** Coche / décoche un jour passé au calendrier. Renvoie un message d'erreur ou null. */
  toggleTrainingDay: (day: string) => string | null;
  /** Heure du jeu en ms (heure réelle + jours ajoutés par les outils de test). */
  gameNow: () => number;
  /** Cartes chez Basile. */
  grading: GradingJob[];
  /** Confier une carte à Basile : renvoie un message d'erreur ou null. */
  submitGrading: (cardId: string) => string | null;
  /** Faire repasser une carte notée chez Basile (tenter +1 point) : message d'erreur ou null. */
  submitUpgrade: (cardId: string) => string | null;
  /** Révéler une expertise terminée (la note est appliquée à la carte). */
  revealGrading: (cardId: string) => GradeReveal | { error: string };
  /** Duels restants aujourd'hui. */
  duelsLeft: number;
  findOpponent: (avoid?: string[]) => Opponent | { error: string };
  /** Duel amical contre un ami : son deck est ramené à la puissance du mien. */
  friendOpponent: (botId: string) => Opponent | { error: string };
  /** Décompte un duel au lancement du combat (message d'erreur ou null). */
  beginDuel: () => string | null;
  /** Fin du combat : récompenses et historique. */
  endDuel: (f: Fight, opp: Opponent) => DuelRecord;
  setConsigne: (c: Consigne) => void;
  finishCombatTuto: () => void;
  resetCombatTuto: () => void;
  /** Passe de saison : récupère un palier (ou tous). */
  claimPass: (tier?: number) => { gc: number; boosters: number } | { error: string };
  claimChallenge: () => { gc: number; xp: number } | { error: string };
  tools: {
    nextDay: () => void; addGc: (n: number) => void; reset: () => void; advanceHours: (h: number) => void; giveCard: (r: Rarity, grade?: number) => void;
    openTestBooster: (r: Rarity) => void; advanceDays: (n: number) => void; resetTutorial: () => void; finishGradings: (grade?: number) => void; addDuels: (n: number) => void;
    addPassXp: (n: number) => void;
  };
}

const Ctx = createContext<Game | null>(null);
export const useGame = () => {
  const g = useContext(Ctx);
  if (!g) throw new Error("useGame hors GameProvider");
  return g;
};

/** Démo : la partie est rangée à part, la sauvegarde d'un vrai joueur sur le même téléphone n'est jamais touchée. */
let storageKey = STORAGE_KEY;
function load(): Persisted | null {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? (JSON.parse(raw) as Persisted) : null;
  } catch {
    return null;
  }
}
/** Partie démo : reprise si elle date de moins de 12 h, sinon une nouvelle, complète. */
function loadDemo(): Persisted {
  try {
    const at = Number(localStorage.getItem(DEMO_AT_KEY) ?? 0);
    const saved = Date.now() - at < DEMO_MAX_AGE_MS ? load() : null;
    if (saved) return saved;
  } catch { /* ignoré */ }
  try { localStorage.setItem(DEMO_AT_KEY, String(Date.now())); } catch { /* ignoré */ }
  return { player: demoState(parisDay(new Date()), secureRng), opening: null };
}
function loadSync(): SyncInfo | null {
  try { const raw = localStorage.getItem(SYNC_KEY); return raw ? (JSON.parse(raw) as SyncInfo) : null; } catch { return null; }
}
function saveSync(s: SyncInfo) {
  try { localStorage.setItem(SYNC_KEY, JSON.stringify(s)); } catch { /* ignoré */ }
}
const accountText = () => { try { return localStorage.getItem(ACCOUNT_KEY); } catch { return null; } };

export function GameProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [player, setPlayer] = useState<PlayerState>(() => createAccount());
  const [opening, setOpening] = useState<OpeningSession | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [guest, setGuest] = useState<{ used: boolean; cards: number }>({ used: false, cards: 0 });
  const accountRef = useRef<Account | null>(null);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rev = useRef(0); // compte les changements, pour savoir si d'autres ont eu lieu pendant un envoi
  // Copie synchrone pour que chaque action lise le dernier état, même enchaînée dans le même tick
  // ou joué dans un autre onglet (voir src/lib/tabs.ts). L'affecter l'enregistre sur l'appareil.
  const [live] = useState(() => sharedCell<Persisted>({
    key: () => storageKey,
    initial: { player, opening },
    onForeign: () => {
      rev.current++;
      // après le rendu ou l'action en cours, et toujours avec la toute dernière version
      queueMicrotask(() => { const p = live.current; setPlayer(p.player); setOpening(p.opening); });
    },
  }));
  // Sauvegarde en ligne (compte connecté seulement) : voir src/lib/sync.ts. Suivi commun à tous les onglets.
  const [sync] = useState(() => sharedCell<SyncInfo | null>({
    key: () => SYNC_KEY,
    initial: null,
    whenRemoved: null,
    // un autre onglet a répondu à « Quelle partie garder ? » : la question n'a plus lieu d'être ici
    onForeign: (s, before) => { if (choiceRef.current && (s?.userId !== before?.userId || s?.base !== before?.base)) setChoice(null); },
  }));
  const pushing = useRef<Promise<void> | null>(null);
  const pushAgain = useRef(false);
  const pushRef = useRef<() => Promise<void>>(async () => {});
  const setSync = (s: SyncInfo | null) => { sync.current = s; };
  const accountSeen = useRef<string | null>(null); // compte écrit sur l'appareil, vu en dernier par cet onglet
  /** Vrai quand le serveur a confirmé la session et que les deux copies ont été comparées. */
  const verified = useRef(false);
  const verifying = useRef(false);
  const verifyRef = useRef<() => Promise<void>>(async () => {});
  const [copyChoice, setCopyChoice] = useState<CopyChoice | null>(null);
  const choiceRef = useRef<CopyChoice | null>(null);
  const setChoice = (c: CopyChoice | null) => { choiceRef.current = c; setCopyChoice(c); };
  const [reconnect, setReconnect] = useState<{ email: string } | null>(null);
  const [recovery, setRecoveryState] = useState<Recovery | null>(null);
  const recoveryRef = useRef<Recovery | null>(null);
  const setRecovery = (r: Recovery | null) => {
    recoveryRef.current = r;
    setRecoveryState(r);
    if (!r) try { window.history.replaceState(null, "", "/"); } catch { /* ignoré */ }
  };

  /** `auto` : changement que le joueur n'a pas fait lui-même (Marché qui avance, minuit). */
  const commit = useCallback((next: Persisted, auto = false) => {
    live.current = next; // écrit AVANT toute animation : le tirage ne peut pas être relancé
    setPlayer(next.player);
    setOpening(next.opening);
    // sauvegarde en ligne (au plus une fois toutes les 2 s)
    const s = sync.current;
    if (s) {
      rev.current++;
      setSync(afterChange(s, auto, Date.now()));
      if (syncTimer.current) clearTimeout(syncTimer.current);
      syncTimer.current = setTimeout(() => { void pushRef.current(); }, 2000);
    }
  }, []);

  /** Remplace la partie du téléphone par la copie en ligne (enregistrée depuis un autre appareil). */
  const adopt = useCallback((state: PlayerState, updatedAt: string, userId: string) => {
    const next: Persisted = { player: normalizeState(state, secureRng, parisDay(new Date())), opening: null };
    live.current = next;
    setPlayer(next.player);
    setOpening(null);
    setSync({ userId, base: updatedAt, dirty: false, savedAt: Date.now() });
  }, []);

  const saveAccount = useCallback((a: Account | null) => {
    accountRef.current = a;
    setAccount(a);
    try { if (a) localStorage.setItem(ACCOUNT_KEY, JSON.stringify(a)); else localStorage.removeItem(ACCOUNT_KEY); } catch { /* ignoré */ }
    accountSeen.current = accountText();
  }, []);

  /** Horloge du jeu : l'heure réelle + un décalage de jours (outil de test). */
  const clock = () => new Date(Date.now() + (live.current.player.extra?.dayShift ?? 0) * 86_400_000);
  /** Applique une action et enregistre l'événement pour les missions, la série et la saison. */
  const trk =(p: PlayerState, kind: EventKind, n = 1) => track(p, kind, secureRng, parisDay(clock()), finalRank, n);

  useEffect(() => {
    const demo = isDemoPath(window.location.pathname);
    if (demo) storageKey = DEMO_STORAGE_KEY;
    const saved = demo ? loadDemo() : load();
    const initial0 = saved ?? { player: createAccount(), opening: null };
    const now0 = Date.now() + (initial0.player.extra?.dayShift ?? 0) * 86_400_000;
    const norm = normalizeState(initial0.player, secureRng, parisDay(new Date(now0)));
    const def = runDefenses(norm, secureRng, parisDay(new Date(now0)), now0);
    const initial = { ...initial0, player: def.state };
    if (def.total > 0) setTimeout(() => say(defenseMessage(def)), 1500);
    live.start(initial);
    live.current = initial;
    setPlayer(initial.player);
    setOpening(initial.opening);
    // compte : sauvegarde ancienne (prototype) avec pseudo → compte local automatique
    let acc: Account | null = null;
    // démo : compte fictif, jamais enregistré ni relié à Supabase
    if (demo) acc = { email: "", cloud: false, demo: true };
    else try { const raw = localStorage.getItem(ACCOUNT_KEY); acc = raw ? (JSON.parse(raw) as Account) : null; } catch { /* ignoré */ }
    if (!acc && initial.player.name) acc = { email: "", cloud: false };
    const track0 = demo || !cloudEnabled ? null : loadSync();
    if (track0 && !acc?.cloud) {
      // ancien bug : ouvrir GymDeck sans réseau effaçait le compte du téléphone. On le remet, avec tout ce qui a été joué depuis.
      acc = { email: "", cloud: true, userId: track0.userId };
      saveSync(recoverLostAccount(track0));
    }
    // la démo n'a pas de sauvegarde en ligne : elle ne regarde jamais celle du vrai compte
    if (!demo) sync.start(acc?.cloud ? loadSync() ?? (acc.userId ? { userId: acc.userId, base: null, dirty: false, played: false, savedAt: Date.now() } : null) : null);
    accountSeen.current = accountText();
    accountRef.current = acc;
    setAccount(acc);
    const link = demo || !cloudEnabled ? null : recoveryLink(window.location.search, window.location.hash);
    if (link) {
      // lien « mot de passe oublié » : rien d'autre ne touche au compte tant que cet écran est ouvert
      const known = acc?.email ?? "";
      setRecovery({ step: link === "expired" ? "expired" : "loading", email: known });
      if (link !== "expired") void (link === "link" ? cloudOpenRecovery() : cloudSession()).then((s) => {
        if (recoveryRef.current?.step !== "loading") return;
        if (s.status === "ok") setRecovery({ step: "form", email: s.user.email, user: s.user });
        else setRecovery({ step: s.status === "ended" ? "expired" : "offline", email: known });
      });
    } else if (acc?.cloud) void verifyRef.current();
    const gr = loadGuest();
    setGuest({ used: !!gr, cards: gr?.cards.length ?? 0 });
    setReady(true);
  }, [saveAccount]); // eslint-disable-line react-hooks/exhaustive-deps

  // plusieurs onglets ouverts : ce qui est joué dans l'un apparaît tout de suite dans les autres
  useEffect(() => {
    if (!ready) return;
    const check = () => {
      // connexion ou déconnexion dans un autre onglet : on repart de zéro avec le bon compte (tout est déjà enregistré)
      if (!accountRef.current?.demo && !recoveryRef.current && accountText() !== accountSeen.current) { window.location.reload(); return; }
      void live.current; // relit la partie et son suivi s'ils ont changé
      void sync.current;
    };
    const onShow = () => { if (document.visibilityState === "visible") check(); };
    window.addEventListener("storage", check);
    window.addEventListener("pageshow", check);
    document.addEventListener("visibilitychange", onShow);
    return () => { window.removeEventListener("storage", check); window.removeEventListener("pageshow", check); document.removeEventListener("visibilitychange", onShow); };
  }, [ready, live, sync]);

  // passage à minuit (jour de Paris) pendant que l'appli est ouverte : missions et saison se remettent à jour
  useEffect(() => {
    if (!ready) return;
    const t = setInterval(() => {
      const p = live.current.player;
      const n0 = normalizeState(p, secureRng, parisDay(clock()));
      const n = runDefenses(n0, secureRng, parisDay(clock()), clock().getTime()).state;
      if (n !== p) commit({ ...live.current, player: n }, true);
    }, 60000);
    return () => clearInterval(t);
  }, [ready, commit]);

  /** Fait avancer le marché (acheteurs simulés, fins d'enchères) et annonce ce qui s'est passé. */
  const runSync = useCallback(() => {
    const p = live.current.player;
    const r = syncMarket(p, secureRng, marketNow(p.market, Date.now()));
    if (!r.changed) return;
    let st = r.state;
    for (const ev of r.events) if (ev.kind === "won" || ev.kind === "sold") st = trk(st, ev.kind);
    commit({ ...live.current, player: st }, true);
    if (r.events.some((e) => e.kind === "sold")) sfx.coin();
    else if (r.events.some((e) => e.kind === "won")) sfx.good();
    if (r.events.length === 1) say(r.events[0]!.message);
    else if (r.events.length > 1) say(`${r.events.length} nouveautés sur le Marché`);
  }, [commit]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready) return;
    runSync();
    const t = setInterval(runSync, 20000);
    return () => clearInterval(t);
  }, [ready, runSync]);

  const say = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  /**
   * Compare la copie du téléphone et celle en ligne, et garde la bonne (voir src/lib/sync.ts).
   * Renvoie vrai si la copie du téléphone doit être envoyée. `sure` : le serveur vient de confirmer la session.
   */
  const settle = useCallback(async (userId: string, sure = false): Promise<boolean> => {
    const stamp = await cloudStamp(userId);
    const known = sync.current?.userId === userId;
    if (stamp === undefined) { verified.current = false; return false; } // serveur injoignable : on revérifiera
    // copie en ligne « disparue » : c'est aussi ce que répond le serveur à une session finie. On vérifie la session d'abord.
    if (stamp === null && known && sync.current?.base && !sure) { verified.current = false; return false; }
    const verdict = resolveCopies(known ? sync.current : null, userId, stamp);
    if (verdict === "local") {
      const cur = known ? sync.current : null;
      setSync({
        userId, base: stamp, savedAt: cur?.savedAt ?? Date.now(), played: cur?.played,
        dirty: cur ? cur.dirty || (cur.base !== stamp && !isOwnSave(cur, stamp)) : true,
      });
      return true;
    }
    const remote = await cloudLoad(userId);
    if (!remote) { verified.current = false; return false; }
    const cur = sync.current;
    if (cur && cur.userId !== userId) return false; // changement de compte entre-temps
    // le joueur a pu jouer pendant le chargement : on regarde de nouveau avant de remplacer sa partie
    if (cur && resolveCopies(cur, userId, remote.updatedAt) === "ask") {
      setChoice({ userId, remote: normalizeState(remote.state, secureRng, parisDay(new Date())), updatedAt: remote.updatedAt, localAt: cur.savedAt });
      return false;
    }
    adopt(remote.state, remote.updatedAt, userId);
    if (known) say(OTHER_DEVICE_MSG);
    return false;
  }, [adopt, say]);

  /** Envoie la partie en ligne, sans jamais écraser ce qu'un autre appareil a enregistré entre-temps. */
  const push = useCallback((): Promise<void> => {
    if (pushing.current) { pushAgain.current = true; return pushing.current; }
    const sendOnce = async () => {
      const s = sync.current;
      if (!s || !s.dirty || choiceRef.current) return;
      const sending = live.current.player; // lu avant `rev` : la lecture peut reprendre ce qu'un autre onglet vient de jouer
      const startRev = rev.current;
      // même date tant que la réponse n'est pas arrivée : si le réseau coupe au milieu, on reconnaîtra notre envoi
      const stamp = s.sent ?? new Date().toISOString();
      if (!s.sent) setSync({ ...s, sent: stamp });
      const r = await cloudSave(s.userId, sending, s.base, stamp);
      const cur = sync.current;
      if (!cur || cur.userId !== s.userId) return; // déconnecté entre-temps
      if (r.ok) {
        if (cur.base !== s.base) return; // un autre onglet a déjà enregistré une version plus récente
        void live.current; // un autre onglet a pu jouer pendant l'envoi : `rev` en tient compte
        const again = rev.current !== startRev;
        setSync({ ...cur, base: r.updatedAt, dirty: again, played: again ? cur.played : false, sent: undefined });
      } else if (r.conflict) {
        if (await settle(s.userId) && sync.current?.base !== s.base) pushAgain.current = true;
      } else verified.current = false; // la partie reste à envoyer : session et copies seront revérifiées
    };
    const run = async () => { do { pushAgain.current = false; await sendOnce(); } while (pushAgain.current); };
    pushing.current = run().finally(() => { pushing.current = null; });
    return pushing.current;
  }, [settle]);
  pushRef.current = push;

  /** Met de côté la partie non envoyée d'un autre compte : elle reviendra quand il se reconnectera sur ce téléphone. */
  const setAside = () => {
    const s = sync.current;
    if (s?.dirty) keepAside({ player: live.current.player, sync: s });
  };

  /**
   * Entre dans un compte reconnu par le serveur et retrouve sa partie.
   * Renvoie faux, sans rien changer, si la partie en ligne n'a pas pu être lue.
   */
  const enter = async (u: CloudUser, fallbackName?: string): Promise<boolean> => {
    const account: Account = { email: u.email, cloud: true, userId: u.id };
    const open = () => { setReconnect(null); setChoice(null); verified.current = true; saveAccount(account); };
    const mine = sync.current?.userId === u.id;
    const kept = mine ? null : readKept(u.id);
    if (!mine && !kept) {
      const saved = await cloudLoad(u.id);
      if (saved === undefined) return false;
      setAside();
      open();
      if (saved) { adopt(saved.state, saved.updatedAt, u.id); return true; }
      // première connexion d'un compte tout juste créé (après la confirmation par e-mail) : les cartes invitées le rejoignent
      const base = withGuestCards(normalizeState({ ...createAccount(), name: u.name ?? fallbackName }, secureRng, parisDay(new Date())));
      setSync({ userId: u.id, base: null, dirty: false, savedAt: Date.now() });
      commit({ player: base, opening: null });
      void push();
      return true;
    }
    if (kept) {
      setAside();
      setSync(null);
      commit({ player: normalizeState(kept.player, secureRng, parisDay(new Date())), opening: null });
      setSync(kept.sync);
      dropKept(u.id);
    }
    open();
    if (await settle(u.id, true)) await push();
    return true;
  };

  /** Demande au serveur si la session est toujours valable, puis compare les copies. Sans réponse, on ne touche à rien. */
  const verify = async () => {
    const acc = accountRef.current;
    if (!acc?.cloud || verifying.current || recoveryRef.current) return;
    verifying.current = true;
    try {
      const s = await cloudSession();
      if (accountRef.current !== acc || recoveryRef.current) return; // déconnecté entre-temps
      if (s.status === "ok") await enter(s.user);
      else if (s.status === "ended") {
        // session terminée : il faut se reconnecter, mais la partie et son suivi restent sur le téléphone
        accountRef.current = null;
        setAccount(null);
        setReconnect({ email: acc.email });
      }
    } finally { verifying.current = false; }
  };
  verifyRef.current = verify;

  /** Vérifie si un autre appareil a enregistré la partie, et la récupère le cas échéant. */
  const pull = useCallback(async () => {
    if (choiceRef.current) return;
    if (!verified.current) { await verifyRef.current(); return; }
    const s = sync.current;
    if (!s || pushing.current) return;
    if (s.dirty) { await push(); return; } // l'envoi détecte lui-même un enregistrement venu d'ailleurs
    const stamp = await cloudStamp(s.userId);
    if (stamp === undefined) { verified.current = false; return; }
    if (!changedElsewhere(s, stamp) || sync.current?.userId !== s.userId || pushing.current) return;
    if (await settle(s.userId)) await push();
  }, [push, settle]);

  // compte en ligne : vérification toutes les 20 s et à chaque retour sur l'appli
  useEffect(() => {
    if (!ready || !account?.cloud) return;
    const onShow = () => { if (document.visibilityState === "visible") void pull(); };
    const t = setInterval(() => void pull(), 20000);
    const onOnline = () => void pull();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("online", onOnline);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onShow); window.removeEventListener("online", onOnline); };
  }, [ready, account?.cloud, pull]);

  const today = parisDay(new Date(Date.now() + (player.extra?.dayShift ?? 0) * 86_400_000));

  /** Nouveau compte : ajoute les cartes du booster invité à la partie, puis les retire du navigateur. */
  const withGuestCards = (s: PlayerState): PlayerState => {
    const gr = loadGuest();
    if (!gr?.cards.length) return s;
    saveGuest({ cards: [], used: true });
    setGuest({ used: true, cards: 0 });
    return addGuestCards(s, gr.cards);
  };

  const tools_advanceDays = (n: number) => {
    const p = live.current.player;
    const e = p.extra;
    if (!e) return;
    const shifted: PlayerState = { ...p, extra: { ...e, dayShift: (e.dayShift ?? 0) + n } };
    const day = parisDay(new Date(Date.now() + (shifted.extra!.dayShift ?? 0) * 86_400_000));
    commit({ ...live.current, player: normalizeState(shifted, secureRng, day) });
  };

  const game = useMemo<Game>(() => ({
    ready,
    player,
    opening,
    sessionDoneToday: player.lastSessionDay === today,
    loginDoneToday: player.lastLoginDay === today,
    toast,
    say,
    market: player.market ?? emptyMarket(),
    marketClock: () => marketNow(live.current.player.market, Date.now()),
    deckCards: player.deck.map((id) => player.cards.find((c) => c.id === id)).filter((c): c is OwnedCard => !!c),

    startOpening: (boosterId) => {
      const { player: p } = live.current;
      const b = p.boosters.find((x) => x.id === boosterId);
      if (!b) return;
      commit({ player: p, opening: { boosterId, kind: b.kind, phase: "closed", cardIds: [], revealed: [], index: 0 } });
    },

    openNow: () => {
      const { player: p, opening: o } = live.current;
      if (!o || o.phase !== "closed") return;
      const r = openPendingBooster(p, o.boosterId, secureRng);
      if (!r.ok) return;
      // la plus rare en dernier (affichage seulement)
      const shown = revealOrder(r.cards).map((i) => r.cards[i]!);
      const known = new Set(p.cards.map((c) => `${c.exerciseSlug}|${c.rarity}`));
      const fresh = shown.map((c: OwnedCard) => { const k = `${c.exerciseSlug}|${c.rarity}`; const n = !known.has(k); known.add(k); return n; });
      // booster invité : les cartes sont aussi gardées à part, pour les ajouter au compte qui sera créé
      if (o.guest) { saveGuest({ cards: r.cards, used: true }); setGuest({ used: true, cards: r.cards.length }); }
      commit({
        player: trk(r.state, "open"),
        opening: {
          ...o, phase: "cards", cardIds: shown.map((c) => c.id), revealed: r.cards.map(() => false), index: 0,
          isNew: fresh,
          pityTriggered: r.pityTriggered,
        },
      });
    },

    revealAll: () => {
      const { player: p, opening: o } = live.current;
      if (!o) return;
      commit({ player: p, opening: { ...o, revealed: o.revealed.map(() => true) } });
    },

    finishOpening: () => {
      const { player: p, opening: o } = live.current;
      if (!o || o.phase !== "cards") return;
      commit({ player: p, opening: { ...o, phase: "summary", revealed: o.revealed.map(() => true) } });
    },

    reveal: (i) => {
      const { player: p, opening: o } = live.current;
      if (!o || o.revealed[i]) return;
      const revealed = o.revealed.map((v, k) => (k === i ? true : v));
      commit({ player: p, opening: { ...o, revealed } });
    },

    setIndex: (i) => {
      const { player: p, opening: o } = live.current;
      if (!o || o.index === i) return;
      commit({ player: p, opening: { ...o, index: i } });
    },

    closeOpening: () => {
      const { player: p, opening: o } = live.current;
      // booster invité refermé sans l'ouvrir : il disparaît (il reste disponible sur l'accueil)
      const keep = o?.guest && o.phase === "closed" ? { ...p, boosters: p.boosters.filter((b) => b.id !== o.boosterId) } : p;
      commit({ player: keep, opening: null });
    },

    validate: () => {
      const r = validateSession(live.current.player, clock());
      if (!r.ok) return r.error;
      // Le booster de séance vient d'être ajouté en dernier : on enchaîne directement sur son ouverture.
      const b = r.state.boosters[r.state.boosters.length - 1]!;
      commit({ player: trk(r.state, "session"), opening: { boosterId: b.id, kind: b.kind, phase: "closed", cardIds: [], revealed: [], index: 0 } });
      return null;
    },

    claim: () => {
      const r = claimLogin(live.current.player, clock());
      if (!r.ok) return r.error;
      commit({ ...live.current, player: trk(r.state, "login") });
      return r.bonusBooster ? "bonus" : null;
    },

    buy: () => {
      const r = buyBooster(live.current.player);
      if (!r.ok) return { error: r.error };
      commit({ ...live.current, player: trk(r.state, "buy") });
      return { boosterId: r.state.boosters[r.state.boosters.length - 1]!.id };
    },

    discard: (cardId) => {
      const r = discardCard(live.current.player, cardId);
      if (!r.ok) return { error: r.error };
      commit({ ...live.current, player: trk(r.state, "discard") });
      return { gained: r.gained, shards: r.shards };
    },

    discardMany: (ids) => {
      const r = discardManyFn(live.current.player, ids);
      if (!r.ok) return { error: r.error };
      commit({ ...live.current, player: trk(r.state, "discard") });
      return { gained: r.gained, shards: r.shards, count: r.count };
    },

    craft: (exerciseSlug, rarity) => {
      const r = craftCardFn(live.current.player, exerciseSlug, rarity, secureRng);
      if (!r.ok) return { error: r.error };
      commit({ ...live.current, player: trk(r.state, "craft") });
      return { card: r.card };
    },

    setName: (name) => {
      const r = setNameFn(live.current.player, name);
      if (!r.ok) return r.error;
      commit({ ...live.current, player: r.state });
      return null;
    },

    setDeck: (ids) => {
      const r = setDeckFn(live.current.player, ids);
      if (!r.ok) return r.error;
      commit({ ...live.current, player: trk(r.state, "deck") });
      return null;
    },

    autoDeck: () => {
      const r = autoDeckFn(live.current.player);
      if (!r.ok) return r.error;
      commit({ ...live.current, player: trk(r.state, "deck") });
      return null;
    },

    toggleDeck: (cardId) => {
      const p = live.current.player;
      const card = p.cards.find((c) => c.id === cardId);
      if (!card) return { ok: false, msg: "Carte introuvable." };
      let next: string[];
      let msg: string;
      if (p.deck.includes(cardId)) {
        next = p.deck.filter((id) => id !== cardId);
        msg = "Carte retirée de ton deck.";
      } else {
        const same = p.deck.find((id) => p.cards.find((c) => c.id === id)?.exerciseSlug === card.exerciseSlug);
        if (same) { next = p.deck.map((id) => (id === same ? cardId : id)); msg = "Carte remplacée dans ton deck."; }
        else if (p.deck.length >= DECK_SIZE) return { ok: false, msg: "Deck complet : retire d’abord une carte." };
        else { next = [...p.deck, cardId]; msg = "Carte ajoutée à ton deck."; }
      }
      const r = setDeckFn(p, next);
      if (!r.ok) return { ok: false, msg: r.error };
      commit({ ...live.current, player: trk(r.state, "deck") });
      return { ok: true, msg };
    },

    bid: (auctionId, amount) => {
      const p = live.current.player;
      const r = placeBid(p, auctionId, amount, marketNow(p.market, Date.now()));
      if (!r.ok) return r.error;
      commit({ ...live.current, player: trk(r.state, "bid") });
      return null;
    },

    listCard: (cardId, price, hours) => {
      const p = live.current.player;
      const r = listCardFn(p, secureRng, cardId, price, hours, marketNow(p.market, Date.now()));
      if (!r.ok) return r.error;
      commit({ ...live.current, player: trk(r.state, "list") });
      return null;
    },

    cancelAuction: (auctionId) => {
      const p = live.current.player;
      const r = cancelAuctionFn(p, auctionId, marketNow(p.market, Date.now()));
      if (!r.ok) return r.error;
      commit({ ...live.current, player: r.state });
      return null;
    },

    cloudEnabled,
    account,
    extra: player.extra ?? ({} as Extra),
    day: today,

    gameNow: () => clock().getTime(),
    grading: player.grading ?? [],
    submitGrading: (cardId) => {
      const r = submitGradingFn(live.current.player, cardId, secureRng, clock().getTime());
      if (!r.ok) return r.error;
      commit({ ...live.current, player: trk(r.state, "grade") });
      return null;
    },
    submitUpgrade: (cardId) => {
      const r = submitUpgradeFn(live.current.player, cardId, secureRng, clock().getTime());
      if (!r.ok) return r.error;
      commit({ ...live.current, player: trk(r.state, "grade") });
      return null;
    },
    revealGrading: (cardId) => {
      const r = revealGradingFn(live.current.player, cardId, clock().getTime());
      if (!r.ok) return { error: r.error };
      commit({ ...live.current, player: r.state });
      return { card: r.card, grade: r.grade, pct: r.pct, before: r.before, from: r.from };
    },
    duelsLeft: duelsLeftFn(player, today),
    findOpponent: (avoid) => {
      const p = live.current.player;
      const deck = p.deck.map((id) => p.cards.find((c) => c.id === id)).filter((c): c is OwnedCard => !!c);
      if (deck.length < DECK_SIZE) return { error: "Il te faut un deck de 5 cartes pour combattre." };
      return findMatch(secureRng, deck, avoid);
    },
    friendOpponent: (botId) => {
      const p = live.current.player;
      const deck = p.deck.map((id) => p.cards.find((c) => c.id === id)).filter((c): c is OwnedCard => !!c);
      if (deck.length < DECK_SIZE) return { error: "Il te faut un deck de 5 cartes pour combattre." };
      const bot = botById(botId);
      if (!bot) return { error: "Ami introuvable." };
      const cards = equalize(botDeck(bot), deckPower(deck));
      const cons: Consigne[] = ["agressif", "equilibre", "prudent"];
      return { key: `ami-${bot.id}-${Date.now()}`, name: bot.name, cards, power: deckPower(cards), consigne: cons[secureRng.int(0, 2)]!, friendly: true };
    },
    beginDuel: () => {
      const r = beginDuelFn(live.current.player, parisDay(clock()));
      if (!r.ok) return r.error;
      commit({ ...live.current, player: r.state });
      return null;
    },
    endDuel: (f, opp) => {
      const day = parisDay(clock());
      const r = finishDuel(live.current.player, f, opp, day, clock().getTime());
      let st = r.state;
      if (!opp.friendly) { st = trk(st, "duel"); if (r.record.outcome === "win") st = trk(st, "duelWin"); }
      const e = st.extra;
      if (e && !e.combatTutoDone) st = { ...st, extra: { ...e, combatTutoDone: true } };
      commit({ ...live.current, player: st });
      return r.record;
    },
    setConsigne: (c) => {
      const p = live.current.player;
      if (p.extra) commit({ ...live.current, player: { ...p, extra: { ...p.extra, consigne: c } } });
    },
    finishCombatTuto: () => {
      const p = live.current.player;
      if (p.extra && !p.extra.combatTutoDone) commit({ ...live.current, player: { ...p, extra: { ...p.extra, combatTutoDone: true } } });
    },
    resetCombatTuto: () => {
      const p = live.current.player;
      if (p.extra) commit({ ...live.current, player: { ...p, extra: { ...p.extra, combatTutoDone: false } } });
    },
    claimPass: (tier) => {
      const r = claimPassFn(live.current.player, parisDay(clock()), tier);
      if (!r.ok) return { error: r.error };
      commit({ ...live.current, player: r.state });
      return { gc: r.gc, boosters: r.boosters };
    },
    claimChallenge: () => {
      const r = claimChallengeFn(live.current.player, parisDay(clock()), clock().getTime());
      if (!r.ok) return { error: r.error };
      commit({ ...live.current, player: r.state });
      return { gc: r.gc, xp: r.xp };
    },

    signUp: async (email, password, name) => {
      const nm = setNameFn(live.current.player, name);
      if (!nm.ok) return nm.error;
      const r = await cloudSignUp(email.trim(), password, name.trim());
      if (!r.ok) return r.error;
      if (r.needsConfirm || !r.user) return "confirm";
      setAside(); // partie non envoyée d'un autre compte : gardée
      setReconnect(null);
      setChoice(null);
      verified.current = true;
      saveAccount({ email: r.user.email, cloud: true, userId: r.user.id });
      const fresh = withGuestCards(normalizeState({ ...createAccount(), name: nm.state.name }, secureRng, parisDay(new Date())));
      setSync({ userId: r.user.id, base: null, dirty: false, savedAt: Date.now() });
      commit({ player: fresh, opening: null });
      void push();
      return null;
    },

    signIn: async (email, password) => {
      const r = await cloudSignIn(email.trim(), password);
      if (!r.ok || !r.user) return r.ok ? "Connexion impossible." : r.error;
      if (await enter(r.user, email.split("@")[0])) return null;
      return OFFLINE_MSG;
    },

    resetPassword: (email) => cloudResetPassword(email.trim()),

    recovery,
    setNewPassword: async (password) => {
      const r = recoveryRef.current;
      if (!r) return null;
      const e = await cloudUpdatePassword(password);
      if (e === "ended") { setRecovery({ ...r, step: "expired" }); return null; }
      if (e) return e;
      setRecovery({ ...r, step: "done" });
      return null;
    },
    finishRecovery: async () => {
      const r = recoveryRef.current;
      if (!r?.user) return null;
      if (!(await enter(r.user))) return OFFLINE_MSG;
      setRecovery(null);
      return null;
    },
    leaveRecovery: () => { setRecovery(null); void verifyRef.current(); },

    localStart: (email, name) => {
      const r = setNameFn(live.current.player, name);
      if (!r.ok) return r.error;
      saveAccount({ email: email.trim(), cloud: false });
      // mode test : la partie du navigateur devient le compte, les cartes invitées y sont déjà
      if (loadGuest()?.cards.length) { saveGuest({ cards: [], used: true }); setGuest({ used: true, cards: 0 }); }
      commit({ ...live.current, player: r.state });
      return null;
    },

    signOut: async (force = false) => {
      const acc = accountRef.current;
      // démo : pas de compte à déconnecter, on quitte simplement la démo
      if (acc?.demo) { window.location.assign("/"); return null; }
      if (acc?.cloud) {
        await push();
        if (sync.current?.dirty) await push(); // changement pendant l'envoi
        if (choiceRef.current) return null; // deux parties à départager d'abord
        if (sync.current?.dirty && !force) return "unsent";
        setAside();
        await disablePush();
        await cloudSignOut();
      }
      if (syncTimer.current) clearTimeout(syncTimer.current);
      setSync(null);
      verified.current = false;
      saveAccount(null);
      commit({ player: normalizeState(createAccount(), secureRng, parisDay(new Date())), opening: null });
      return null;
    },

    copyChoice,
    chooseCopy: (keep) => {
      const c = choiceRef.current;
      const s = sync.current;
      if (!c) return;
      setChoice(null);
      if (keep === "cloud") { adopt(c.remote, c.updatedAt, c.userId); return; }
      if (s?.userId !== c.userId) return;
      // la partie du téléphone remplacera celle en ligne (sauf si elle a encore changé : la question reviendra)
      setSync({ ...s, base: c.updatedAt, dirty: true, played: true, sent: undefined });
      void push();
    },
    reconnect,

    deleteAccount: async () => {
      const acc = accountRef.current;
      if (acc?.demo) return "Impossible en mode démo.";
      // plus aucun envoi en ligne : la sauvegarde ne doit pas être recréée juste après la suppression
      if (syncTimer.current) clearTimeout(syncTimer.current);
      const s = sync.current;
      setSync(null);
      if (acc?.cloud) {
        const err = await cloudDeleteAccount();
        if (err) { setSync(s); return err; }
        if (acc.userId) dropKept(acc.userId);
      }
      saveAccount(null);
      commit({ player: normalizeState(createAccount(), secureRng, parisDay(new Date())), opening: null });
      return null;
    },

    claimMission: (scope, id) => {
      const r = claimMissionFn(live.current.player, scope, id, parisDay(clock()));
      if (!r.ok) return r.error;
      commit({ ...live.current, player: r.state });
      return r.reward;
    },
    claimStreak: (days) => {
      const r = claimStreakFn(live.current.player, days, parisDay(clock()));
      if (!r.ok) return r.error;
      commit({ ...live.current, player: r.state });
      return r.reward;
    },
    claimSet: (group, tier) => {
      const r = claimSetFn(live.current.player, group, tier);
      if (!r.ok) return r.error;
      commit({ ...live.current, player: r.state });
      return r.reward;
    },
    claimAchievement: (id) => {
      const r = claimAchFn(live.current.player, id);
      if (!r.ok) return r.error;
      commit({ ...live.current, player: r.state });
      return r.reward;
    },
    claimSeason: () => {
      const r = claimSeasonFn(live.current.player);
      if (!r.ok) return r.error;
      commit({ ...live.current, player: r.state });
      return r.reward;
    },

    addFriend: (code) => {
      const r = addFriendFn(live.current.player, code);
      if (!r.ok) return r.error;
      commit({ ...live.current, player: r.state });
      return null;
    },
    removeFriend: (botId) => commit({ ...live.current, player: removeFriendFn(live.current.player, botId) }),
    toggleShowcase: (cardId) => {
      const r = toggleShowcaseFn(live.current.player, cardId);
      if (!r.ok) return r.error;
      commit({ ...live.current, player: r.state });
      return null;
    },
    trade: (botId, myCardId, offerIndex) => {
      const p = live.current.player;
      const daily = p.extra?.daily.trade ?? 0;
      const r = proposeTrade(p, botId, myCardId, offerIndex, daily);
      if (!r.ok) return { error: r.error };
      commit({ ...live.current, player: trk(r.state, "trade") });
      return { gaveId: r.gave.id, gotId: r.got.id };
    },
    openFirstBooster: () => {
      const { player: p } = live.current;
      const b = p.boosters[0];
      if (b) commit({ player: p, opening: { boosterId: b.id, kind: b.kind, phase: "closed", cardIds: [], revealed: [], index: 0 } });
    },
    demo: !!account?.demo,
    exitDemo: (toSignup) => {
      try { localStorage.removeItem(DEMO_STORAGE_KEY); localStorage.removeItem(DEMO_AT_KEY); } catch { /* ignoré */ }
      window.location.assign(toSignup ? `/#${SIGNUP_HASH}` : "/");
    },
    restartDemo: () => {
      try { localStorage.setItem(DEMO_AT_KEY, String(Date.now())); } catch { /* ignoré */ }
      commit({ player: demoState(parisDay(new Date()), secureRng), opening: null });
      say("Démo remise à zéro.");
    },
    guestUsed: guest.used,
    guestCards: guest.cards,
    openGuestBooster: () => {
      if (loadGuest() || accountRef.current) return;
      const p = live.current.player;
      // tiré comme un booster de séance (probabilités normales), sans toucher aux 2 boosters de bienvenue
      const b: PendingBooster = { id: newId(), kind: "session" };
      commit({ player: { ...p, boosters: [...p.boosters, b] }, opening: { boosterId: b.id, kind: b.kind, phase: "closed", cardIds: [], revealed: [], index: 0, guest: true } });
    },
    finishTutorial: () => {
      const p = live.current.player;
      if (p.extra && !p.extra.tutorialDone) commit({ ...live.current, player: { ...p, extra: { ...p.extra, tutorialDone: true } } });
    },
    setReminder: (rem) => {
      const p = live.current.player;
      if (p.extra) commit({ ...live.current, player: { ...p, extra: { ...p.extra, reminder: rem } } });
    },

    toggleTrainingDay: (day) => {
      const r = toggleDeclaredDay(live.current.player, day, parisDay(clock()));
      if (!r.ok) return r.error;
      commit({ ...live.current, player: r.state });
      return null;
    },

    tools: {
      advanceHours: (h) => {
        const p = live.current.player;
        const m = p.market ?? emptyMarket();
        commit({ ...live.current, player: { ...p, market: { ...m, offsetMs: m.offsetMs + h * HOUR } } });
        runSync();
      },
      nextDay: () => tools_advanceDays(1),
      advanceDays: (n) => tools_advanceDays(n),
      giveCard: (rarity, grade) => {
        const p = live.current.player;
        const base = makeCard(secureRng, rarity);
        const c: OwnedCard = {
          ...base, id: newId(), obtainedSeq: p.seq + 1,
          ...(grade ? { atq: gradedStats(base.atq, base.def, grade).atq, def: gradedStats(base.atq, base.def, grade).def, grade, raw: { atq: base.atq, def: base.def } } : {}),
        };
        commit({ ...live.current, player: { ...p, seq: p.seq + 1, cards: [...p.cards, c] } });
      },
      openTestBooster: (rarity) => {
        const p = live.current.player;
        const id = newId();
        const b: PendingBooster = { id, kind: "shop", force: rarity };
        commit({ player: { ...p, boosters: [...p.boosters, b] }, opening: { boosterId: id, kind: "shop", phase: "closed", cardIds: [], revealed: [], index: 0 } });
      },
      resetTutorial: () => { const p = live.current.player; if (p.extra) commit({ ...live.current, player: { ...p, extra: { ...p.extra, tutorialDone: false } } }); },
      finishGradings: (grade) => {
        const p = live.current.player;
        // option de test : forcer la note des expertises en cours (pour voir les médailles 9 et 10)
        const q = grade ? { ...p, grading: (p.grading ?? []).map((j) => ({ ...j, grade })) } : p;
        commit({ ...live.current, player: finishAll(q, clock().getTime()) });
      },
      addDuels: (n) => {
        const p = live.current.player;
        const e = p.extra;
        if (!e) return;
        const day = parisDay(clock());
        const d = e.duel?.day === day ? e.duel : { day, used: 0, bonus: 0 };
        commit({ ...live.current, player: { ...p, extra: { ...e, duel: { ...d, bonus: d.bonus + n } } } });
      },
      addPassXp: (n) => {
        const p = live.current.player;
        if (p.extra) commit({ ...live.current, player: { ...p, extra: addPassXp(p.extra, n, parisDay(clock())) } });
      },
      addGc: (n) => commit({ ...live.current, player: { ...live.current.player, gc: live.current.player.gc + n } }),
      reset: () => commit({ player: normalizeState({ ...createAccount(), name: live.current.player.name }, secureRng, parisDay(new Date())), opening: null }),
    },
  }), [ready, player, opening, toast, today, account, guest, say, commit, runSync, saveAccount, adopt, push, settle, copyChoice, reconnect, recovery]);

  return <Ctx.Provider value={game}>{children}</Ctx.Provider>;
}
