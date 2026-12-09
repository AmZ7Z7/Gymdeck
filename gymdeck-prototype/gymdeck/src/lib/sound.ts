/**
 * Sons du jeu.
 * - Bruitages enregistrés (cartes, papier, pièces, chocs, verre) : packs Kenney « Casino Audio », « Impact Sounds »
 *   et « Interface Sounds », licence CC0 (libres de droits), allégés dans public/assets/sons. Chargés au premier toucher.
 * - Quelques nappes et montées fabriquées en direct (Web Audio API) pour le suspense UR / LR.
 * Aucun son au simple toucher d'un bouton. Le volume se règle dans Profil et reste gardé sur l'appareil.
 */
import type { Rarity } from "./config";

export type SoundLevel = "off" | "low" | "on";
const KEY = "gymdeck:sound";
const KEY2 = "gymdeck:sound2";

/** Son coupé ou non, et volume (0 à 1). Gardés sur l'appareil. */
let muted = false;
let volume = 0.5;
const gainOf = () => (muted ? 0 : 0.9 * volume);

let ctx: AudioContext | null = null;
let bus: GainNode | null = null; // entrée des sons fabriqués (filtre + écho)
let dry: GainNode | null = null; // entrée des bruitages enregistrés (sans écho : plus net)
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
const listeners = new Set<() => void>();

try {
  const raw = localStorage.getItem(KEY2);
  if (raw) {
    const v = JSON.parse(raw) as { muted?: boolean; volume?: number };
    muted = !!v.muted;
    if (typeof v.volume === "number") volume = Math.max(0, Math.min(1, v.volume));
  } else {
    const v = localStorage.getItem(KEY); // anciens réglages : Coupés / Doux / Normal
    if (v === "off") muted = true; else if (v === "on") volume = 0.8; else if (v === "low") volume = 0.42;
  }
} catch { /* ignoré */ }

function ensure(): AudioContext | null {
  if (muted || typeof window === "undefined") return null;
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = gainOf();
      // Chaîne : bus → filtre passe-bas (coupe tout ce qui pique) → compresseur doux → sortie, + un petit écho en parallèle.
      bus = ctx.createGain();
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 5200; lp.Q.value = 0.5;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20; comp.knee.value = 24; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.25;
      bus.connect(lp); lp.connect(comp); comp.connect(master); master.connect(ctx.destination);
      dry = ctx.createGain(); dry.connect(comp);
      loadSamples(ctx);
      for (const [dt, fb, g] of [[0.13, 0.32, 0.22], [0.21, 0.28, 0.16]] as const) {
        const d = ctx.createDelay(1); d.delayTime.value = dt;
        const f = ctx.createGain(); f.gain.value = fb;
        const damp = ctx.createBiquadFilter(); damp.type = "lowpass"; damp.frequency.value = 2400;
        const wet = ctx.createGain(); wet.gain.value = g;
        lp.connect(d); d.connect(damp); damp.connect(f); f.connect(d); damp.connect(wet); wet.connect(comp);
      }
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (master) master.gain.value = gainOf();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch { return null; }
}

/* ───────── Bruitages enregistrés ───────── */

/** Nombre de variantes de chaque bruitage (fichiers public/assets/sons/<nom>-<n>.wav) : on en tire une au hasard. */
const SAMPLES = {
  flip: 3, slide: 3, place: 4, pack: 2, takeout: 2, coin: 3, coins: 2, confirm: 2, error: 2, glass: 3,
  scratch: 2, punch: 3, punchheavy: 2, bell: 2, metal: 2, thump: 2, wood: 2,
} as const;
type Sample = keyof typeof SAMPLES;
const buffers = new Map<Sample, AudioBuffer[]>();
let samplesRequested = false;

function loadSamples(c: AudioContext) {
  if (samplesRequested) return;
  samplesRequested = true;
  for (const [name, n] of Object.entries(SAMPLES) as [Sample, number][]) {
    for (let k = 1; k <= n; k++) {
      void fetch(`/assets/sons/${name}-${k}.wav`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("son introuvable"))))
        .then((b) => c.decodeAudioData(b))
        .then((buf) => buffers.set(name, [...(buffers.get(name) ?? []), buf]))
        .catch(() => undefined); // un son manquant ne bloque jamais le jeu
    }
  }
}

interface PlayOpts { gain?: number; rate?: number; at?: number; /** variation de hauteur au hasard (0,06 = ±3 %) */ vary?: number }
/** Joue un bruitage (une variante au hasard, hauteur légèrement différente à chaque fois, comme dans les vrais jeux). */
function play(name: Sample, o: PlayOpts = {}): boolean {
  const c = ensure();
  const list = buffers.get(name);
  if (!c || !dry || !list?.length) return false;
  const src = c.createBufferSource();
  src.buffer = list[Math.floor(Math.random() * list.length)]!;
  src.playbackRate.value = (o.rate ?? 1) * (1 + (Math.random() - 0.5) * (o.vary ?? 0.06));
  const g = c.createGain(); g.gain.value = o.gain ?? 0.6;
  src.connect(g).connect(dry);
  src.start(c.currentTime + (o.at ?? 0));
  return true;
}

/** À appeler au premier toucher : les navigateurs n'autorisent le son qu'après un geste. */
export function unlockAudio() { ensure(); }

const persist = () => { try { localStorage.setItem(KEY2, JSON.stringify({ muted, volume })); } catch { /* ignoré */ } };
const notify = () => listeners.forEach((f) => f());

export const getLevel = (): SoundLevel => (muted ? "off" : volume < 0.6 ? "low" : "on");
export const isMuted = () => muted;
export const getVolume = () => volume;
/** Instantané (pour useSyncExternalStore) : change à chaque réglage. */
export const soundSnapshot = () => `${muted ? 1 : 0}:${volume.toFixed(2)}`;
export const subscribeSound = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export function setMuted(m: boolean) {
  muted = m;
  persist();
  if (master) master.gain.value = gainOf();
  if (!m) { ensure(); sfx.coin(); }
  notify();
}
/** Volume de 0 à 1 (le son joue un petit « ding » de test à la fin du réglage). */
export function setVolume(v: number, preview = false) {
  volume = Math.max(0, Math.min(1, v));
  if (volume > 0 && muted) muted = false;
  persist();
  if (master) master.gain.value = gainOf();
  if (preview && !muted) { ensure(); sfx.coin(); }
  notify();
}
export function setLevel(l: SoundLevel) {
  if (l === "off") setMuted(true);
  else { muted = false; setVolume(l === "low" ? 0.42 : 0.8, true); }
}

/** Petite vibration (Android) pour les grands moments ; rien si les sons sont coupés. */
export function haptic(pattern: number | number[]) {
  if (muted) return;
  try { navigator.vibrate?.(pattern); } catch { /* ignoré */ }
}

interface NoiseOpts { type?: BiquadFilterType; f0: number; f1?: number; q?: number; dur: number; gain: number; at?: number; attack?: number }
function noise(o: NoiseOpts) {
  const c = ensure(); if (!c || !bus || !noiseBuf) return;
  const t = c.currentTime + (o.at ?? 0);
  const src = c.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = c.createBiquadFilter(); f.type = o.type ?? "bandpass"; f.Q.value = o.q ?? 0.7;
  f.frequency.setValueAtTime(o.f0, t);
  if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
  const g = c.createGain();
  const a = o.attack ?? 0.02;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.gain, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  src.connect(f).connect(g).connect(bus);
  src.start(t, Math.random()); src.stop(t + o.dur + 0.05);
}

interface ToneOpts { f0: number; f1?: number; type?: OscillatorType; dur: number; gain: number; at?: number; attack?: number }
function tone(o: ToneOpts) {
  const c = ensure(); if (!c || !bus) return;
  const t = c.currentTime + (o.at ?? 0);
  const osc = c.createOscillator(); osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(o.f0, t);
  if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.gain, t + (o.attack ?? 0.012));
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  osc.connect(g).connect(bus);
  osc.start(t); osc.stop(t + o.dur + 0.05);
}

/** Grondement grave (style bande-annonce) : une basse qui tombe, pour les grands moments. */
function boom(gain: number, at = 0, dur = 0.9) {
  tone({ f0: 90, f1: 32, dur, gain, at, attack: 0.008 });
  noise({ type: "lowpass", f0: 260, f1: 80, q: 0.5, dur: dur * 0.7, gain: gain * 0.35, at, attack: 0.01 });
}

export const sfx = {
  /** Carte qui se retourne : vraie carte qui frotte. */
  flip() { play("flip", { gain: 0.45, rate: 1.25 }); },
  /** Passer à la carte suivante : carte qui glisse sur la table. */
  slide() { play("slide", { gain: 0.35 }); },
  /** Le paquet se charge : il tremble dans la main (froissements de plus en plus rapprochés) et ça gronde doucement. */
  charge(dur = 1.1) {
    const hits = Math.round(4 + dur * 4);
    for (let i = 0; i < hits; i++) play("scratch", { gain: 0.12 + (i / hits) * 0.2, rate: 1.1 + i * 0.04, at: dur * Math.pow(i / hits, 0.7) });
    noise({ type: "lowpass", f0: 120, f1: 900, q: 0.4, dur, gain: 0.05, attack: dur * 0.85 });
  },
  /** Déchirure de l'emballage : vrai paquet de cartes qu'on ouvre. */
  tear() { if (!play("pack", { gain: 0.8, vary: 0.04 })) noise({ f0: 1700, f1: 3000, q: 0.9, dur: 0.3, gain: 0.1, attack: 0.03 }); },
  /** Petit crissement de papier pendant que le doigt déchire le paquet. */
  rip() { play("scratch", { gain: 0.22, rate: 1.3, vary: 0.2 }); },
  /** Le paquet s'ouvre : « poum » sourd et éclat de lumière (verre). */
  burst() {
    play("thump", { gain: 0.7, rate: 0.85 });
    play("glass", { gain: 0.3, rate: 1.5, at: 0.05 });
    play("takeout", { gain: 0.45, at: 0.12 });
  },
  /** Cartes posées sur la table, l'une après l'autre. */
  deal(n = 5) { for (let i = 0; i < n; i++) play("place", { gain: 0.4, at: 0.12 + i * 0.1 }); },
  /** Révélation : de plus en plus brillant selon la rareté. */
  reveal(r: Rarity) {
    switch (r) {
      case "C": break; // le bruit de la carte suffit
      case "R": play("glass", { gain: 0.18, rate: 1.4 }); break;
      case "SR": play("glass", { gain: 0.25, rate: 1.6 }); play("glass", { gain: 0.15, rate: 2, at: 0.08 }); break;
      case "SSR":
        play("coins", { gain: 0.3, rate: 1.1 });
        [1.5, 1.8, 2.2].forEach((rate, i) => play("glass", { gain: 0.22, rate, at: 0.06 + i * 0.07 }));
        break;
      case "UR":
        boom(0.18);
        play("bell", { gain: 0.45, rate: 1.25 });
        [1.6, 2, 2.4, 2.9].forEach((rate, i) => play("glass", { gain: 0.25, rate, at: 0.12 + i * 0.07 }));
        break;
      case "LR": sfx.legendary(); break;
    }
  },
  /** Suspense avant une UR : battements de cœur (vrais coups sourds, « boum-boum ») qui s'accélèrent. */
  heartbeat() {
    [0, 0.36, 0.66, 0.9].forEach((t, i) => {
      play("thump", { gain: 0.5 + i * 0.08, rate: 0.7, at: t });
      play("thump", { gain: 0.3 + i * 0.05, rate: 0.75, at: t + 0.13 });
    });
  },
  /** Suspense avant une LÉGENDAIRE (~1,9 s) : le cœur s'emballe, le verre se fissure, un souffle monte. */
  legendCharge() {
    [0, 0.42, 0.78, 1.06, 1.3, 1.5, 1.66, 1.8].forEach((t, i) => {
      play("thump", { gain: 0.45 + i * 0.05, rate: 0.68 + i * 0.02, at: t });
      play("thump", { gain: 0.25 + i * 0.03, rate: 0.72 + i * 0.02, at: t + 0.12 });
    });
    [0.25, 0.6, 0.9, 1.15, 1.35, 1.55, 1.7].forEach((t, i) => play("glass", { gain: 0.1 + i * 0.03, rate: 0.6 + i * 0.12, at: t }));
    noise({ type: "lowpass", f0: 150, f1: 3200, q: 0.6, dur: 1.9, gain: 0.06, attack: 1.75 });
    tone({ f0: 48, f1: 80, dur: 1.9, gain: 0.1, attack: 1.6 });
  },
  /** Explosion légendaire : grondement, cloche lourde, gerbe de verre et de pièces. */
  legendary() {
    boom(0.32, 0, 1.4);
    play("punchheavy", { gain: 0.6, rate: 0.6 });
    play("bell", { gain: 0.55, rate: 0.95 });
    play("bell", { gain: 0.35, rate: 1.42, at: 0.18 });
    [1.2, 1.5, 1.8, 2.2, 2.6, 3].forEach((rate, i) => play("glass", { gain: 0.22, rate, at: 0.1 + i * 0.06 }));
    [0, 1, 2, 3].forEach((i) => play("coins", { gain: 0.2, rate: 1 + i * 0.1, at: 0.5 + i * 0.09 }));
  },
  /** Basile pose sa loupe : petit cliquetis de verre, très discret. */
  loupe() { play("glass", { gain: 0.12, rate: 1.8 }); },
  /** Coup de tampon : « poum » de bois, puis un éclat selon la qualité. */
  stamp(grade: number) {
    play("wood", { gain: 0.8, rate: 0.85 });
    if (grade >= 10) { play("bell", { gain: 0.45, rate: 1.3, at: 0.12 }); [1.6, 2, 2.5].forEach((rate, i) => play("glass", { gain: 0.25, rate, at: 0.2 + i * 0.07 })); }
    else if (grade >= 8) [1.5, 1.9].forEach((rate, i) => play("glass", { gain: 0.22, rate, at: 0.12 + i * 0.08 }));
    else if (grade >= 5) play("confirm", { gain: 0.3, at: 0.12 });
    else play("thump", { gain: 0.3, rate: 0.8, at: 0.14 });
  },
  /** Une carte se pose (deck, ordre de combat). */
  place() { play("place", { gain: 0.4 }); },
  /** Duel : l'adversaire apparaît. */
  versus() { boom(0.14, 0, 0.6); play("metal", { gain: 0.45, rate: 0.75, at: 0.05 }); },
  /** Duel : deux cartes s'entrechoquent. */
  hit(strong = false) { play(strong ? "punchheavy" : "punch", { gain: strong ? 0.75 : 0.6 }); },
  /** Manche gagnée / perdue. */
  roundWin() { play("glass", { gain: 0.2, rate: 1.6 }); },
  roundLose() { play("thump", { gain: 0.3, rate: 0.9 }); },
  /** Fin de duel. */
  victory() {
    boom(0.14, 0, 0.6);
    play("confirm", { gain: 0.45 });
    [0, 1, 2].forEach((i) => play("coins", { gain: 0.3, rate: 1 + i * 0.08, at: 0.25 + i * 0.1 }));
  },
  defeat() { play("thump", { gain: 0.4, rate: 0.75 }); play("error", { gain: 0.2, rate: 0.75, at: 0.15 }); },
  /** Pièces (GC gagnés, enchère posée) : vrais jetons qui tintent. */
  coin() { play("coin", { gain: 0.5 }); play("coins", { gain: 0.35, at: 0.07 }); },
  good() { play("confirm", { gain: 0.4 }); },
  /** Refus : petit bruit d'erreur, discret. */
  error() { play("error", { gain: 0.35 }); },
};
