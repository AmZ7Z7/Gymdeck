/**
 * Sons du jeu.
 * - Bruitages : créés avec ElevenLabs (déc. 2026) dans public/assets/sons/v2, ambiance vraie table de jeu (cartes, aluminium,
 *   pièces) et grondement épique pour UR / LR. Quelques anciens sons Kenney (CC0) restent pour les combats et le tampon.
 * - Quelques nappes et montées fabriquées en direct (Web Audio API) pour le suspense UR / LR.
 * Un petit « tap » de carte au toucher des boutons. Le volume se règle dans Profil et reste gardé sur l'appareil.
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

/** Anciens bruitages Kenney encore utilisés (combats, tampon de l'expert) : fichiers public/assets/sons/<nom>-<n>.wav. */
const SAMPLES = {
  slide: 3, confirm: 2, glass: 3, punch: 3, punchheavy: 2, bell: 2, metal: 2, thump: 2, wood: 2,
} as const;
/**
 * Nouveaux bruitages (ElevenLabs, déc. 2026), fichiers public/assets/sons/v2/<fichier>.mp3.
 * Pour chaque variante : [fichier, début utile (s), durée gardée (s), crête mesurée (dB)].
 * Les sons ont été mesurés un par un (forme, puissance, démarrage) : on coupe le silence du début
 * (aucun retard au toucher) et on remet tout au même niveau (crête ramenée à −3 dB).
 */
const V2 = {
  crinkle: [["crinkle-5", 0, 1, -17.6]],
  tear: [["tear-3", 1.36, 0.6, -3.4], ["tear-2", 1.52, 0.45, -8.1]],
  cardsout: [["cardsout-2", 0.25, 1.45, -10.8]],
  flip: [["flip-1", 0.28, 0.42, -3.2], ["flip-2", 0, 0.4, -10.9]],
  place: [["place-1", 0.06, 0.32, -10.2], ["place-3", 0.07, 0.32, -15.1]],
  tap: [["tap-1", 0, 0.25, -7.9]],
  knock: [["knock-3", 0.3, 0.4, -16.9]],
  coin: [["coin-1", 0.22, 1.05, -5.4], ["coin-2", 0.45, 1.15, -6.6]],
  rumble: [["rumble-3", 0, 2, -5.3]],
  impact: [["impact-2", 0, 4.5, -0.9]],
  shimmer: [["shimmer-3", 0.08, 1.2, -14.5]],
  choir: [["choir-1", 0, 3.6, -4.3]],
} as const satisfies Record<string, readonly (readonly [string, number, number, number])[]>;
type Sample = keyof typeof SAMPLES | keyof typeof V2;
interface Variant { buf: AudioBuffer; off: number; dur: number; norm: number }
const buffers = new Map<Sample, Variant[]>();
let samplesRequested = false;

function loadSamples(c: AudioContext) {
  if (samplesRequested) return;
  samplesRequested = true;
  const add = (name: Sample, url: string, off: number, dur: number, norm: number) =>
    void fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("son introuvable"))))
      .then((b) => c.decodeAudioData(b))
      .then((buf) => buffers.set(name, [...(buffers.get(name) ?? []), { buf, off, dur: Math.min(dur, buf.duration - off), norm }]))
      .catch(() => undefined); // un son manquant ne bloque jamais le jeu
  for (const [name, n] of Object.entries(SAMPLES) as [Sample, number][])
    for (let k = 1; k <= n; k++) add(name, `/assets/sons/${name}-${k}.wav`, 0, 99, 1);
  for (const [name, list] of Object.entries(V2) as [Sample, readonly (readonly [string, number, number, number])[]][])
    for (const [file, off, dur, peak] of list) add(name, `/assets/sons/v2/${file}.mp3`, off, dur, Math.pow(10, (-3 - peak) / 20));
}

interface PlayOpts { gain?: number; rate?: number; at?: number; /** variation de hauteur au hasard (0,06 = ±3 %) */ vary?: number; /** durée max jouée (s), avec fondu de sortie */ len?: number; /** fondu d'entrée (s) */ fadeIn?: number; /** sauter le début du son (s) */ skip?: number }
/** Joue un bruitage (une variante au hasard, hauteur légèrement différente à chaque fois, comme dans les vrais jeux). */
function play(name: Sample, o: PlayOpts = {}): boolean {
  const c = ensure();
  const list = buffers.get(name);
  if (!c || !dry || !list?.length) return false;
  const v = list[Math.floor(Math.random() * list.length)]!;
  const src = c.createBufferSource();
  src.buffer = v.buf;
  const rate = (o.rate ?? 1) * (1 + (Math.random() - 0.5) * (o.vary ?? 0.06));
  src.playbackRate.value = rate;
  const t = c.currentTime + (o.at ?? 0);
  const skip = Math.min(o.skip ?? 0, v.dur * 0.9);
  const real = Math.min(v.dur - skip, (o.len ?? 99) * rate) / rate; // durée réelle à l'écoute
  const level = (o.gain ?? 0.6) * v.norm;
  const g = c.createGain();
  const fi = o.fadeIn ?? 0.004;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(level, t + fi);
  const fo = Math.min(0.25, real * 0.3); // fondu de sortie : jamais de coupure sèche
  g.gain.setValueAtTime(level, Math.max(t + fi, t + real - fo));
  g.gain.linearRampToValueAtTime(0, t + real);
  src.connect(g).connect(dry);
  src.start(t, v.off + skip, real * rate + 0.01);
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
  /** Toucher un bouton ou un menu : petit « tap » de doigt sur une carte. */
  tap() { play("tap", { gain: 0.32, vary: 0.12 }); },
  /** Carte qui se retourne : claquement sec de carte épaisse. */
  flip() { play("flip", { gain: 0.55 }); },
  /** Passer à la carte suivante : la carte glisse. */
  slide() { play("cardsout", { gain: 0.28, rate: 1.25, len: 0.35 }); },
  /** On tient le paquet : l'aluminium se froisse dans la main. */
  charge(dur = 1.1) { play("crinkle", { gain: 0.5, len: Math.max(0.3, dur), fadeIn: 0.08, vary: 0.08 }); },
  /** Déchirure de l'aluminium (le haut du paquet s'arrache). */
  tear() { if (!play("tear", { gain: 0.85, vary: 0.05 })) noise({ f0: 1700, f1: 3000, q: 0.9, dur: 0.3, gain: 0.1, attack: 0.03 }); },
  /** Pendant que le doigt tire sur le haut du paquet : petits froissements. */
  rip() { play("crinkle", { gain: 0.22, len: 0.16, rate: 1.1, vary: 0.25, skip: Math.random() * 0.7 }); },
  /** Le paquet est ouvert : la pile de cartes glisse hors de l'emballage. */
  burst() { play("cardsout", { gain: 0.65 }); },
  /** Cartes posées sur la table, l'une après l'autre. */
  deal(n = 5) { for (let i = 0; i < n; i++) play("place", { gain: 0.45, at: 0.12 + i * 0.1 }); },
  /** Révélation : de plus en plus brillant selon la rareté (or uniquement, rien de criard). */
  reveal(r: Rarity) {
    switch (r) {
      case "C": break; // le bruit de la carte suffit
      case "R": play("shimmer", { gain: 0.18, rate: 1.25, len: 0.5 }); break;
      case "SR": play("shimmer", { gain: 0.3, rate: 1.1, len: 0.7 }); break;
      case "SSR": play("shimmer", { gain: 0.45, len: 1 }); play("place", { gain: 0.35, rate: 0.8 }); break;
      case "UR":
        play("impact", { gain: 0.75, len: 2.2 });
        play("shimmer", { gain: 0.55, at: 0.15 });
        break;
      case "LR": sfx.legendary(); break;
    }
  },
  /** Suspense avant une UR (~1 s) : la fin du grondement, qui monte jusqu'à la révélation. */
  heartbeat() { play("rumble", { gain: 0.9, skip: 0.95, len: 1.05, fadeIn: 0.2, vary: 0 }); },
  /** Suspense avant une LÉGENDAIRE (~1,9 s) : grondement grave complet, de plus en plus fort. */
  legendCharge() {
    play("rumble", { gain: 1, len: 1.95, fadeIn: 0.3, vary: 0 });
    tone({ f0: 42, f1: 70, dur: 1.9, gain: 0.08, attack: 1.6 });
  },
  /** Révélation légendaire : explosion grave, chœur divin, reflet doré. */
  legendary() {
    play("impact", { gain: 0.95, len: 4.2, vary: 0 });
    play("choir", { gain: 0.6, at: 0.12, fadeIn: 0.35, vary: 0 });
    play("shimmer", { gain: 0.5, at: 0.4, vary: 0 });
  },
  /** Basile pose sa loupe : petit reflet très discret. */
  loupe() { play("shimmer", { gain: 0.14, rate: 1.4, len: 0.4 }); },
  /** Coup de tampon : « poum » de bois, puis un éclat selon la qualité. */
  stamp(grade: number) {
    play("wood", { gain: 0.8, rate: 0.85 });
    if (grade >= 10) { play("impact", { gain: 0.4, len: 1.2, at: 0.1 }); play("shimmer", { gain: 0.5, at: 0.15 }); }
    else if (grade >= 8) play("shimmer", { gain: 0.35, len: 0.8, at: 0.12 });
    else if (grade >= 5) play("place", { gain: 0.35, at: 0.12 });
    else play("knock", { gain: 0.5, at: 0.14 });
  },
  /** Une carte se pose (deck, ordre de combat). */
  place() { play("place", { gain: 0.45 }); },
  /** Duel : l'adversaire apparaît. */
  versus() { boom(0.14, 0, 0.6); play("metal", { gain: 0.45, rate: 0.75, at: 0.05 }); },
  /** Duel : deux cartes s'entrechoquent. */
  hit(strong = false) { play(strong ? "punchheavy" : "punch", { gain: strong ? 0.75 : 0.6 }); },
  /** Manche gagnée / perdue. */
  roundWin() { play("shimmer", { gain: 0.22, rate: 1.2, len: 0.5 }); },
  roundLose() { play("knock", { gain: 0.45 }); },
  /** Fin de duel. */
  victory() {
    play("impact", { gain: 0.4, len: 1.4 });
    play("coin", { gain: 0.5, at: 0.25 });
  },
  defeat() { play("knock", { gain: 0.55, rate: 0.8 }); },
  /** Pièces (GC gagnés, enchère posée) : vraies pièces qui tintent dans la main. */
  coin() { play("coin", { gain: 0.5 }); },
  /** Action réussie : carte posée nette + petit reflet. */
  good() { play("place", { gain: 0.4 }); play("shimmer", { gain: 0.16, rate: 1.3, len: 0.4, at: 0.03 }); },
  /** Refus : petit coup sourd sur la table, discret. */
  error() { play("knock", { gain: 0.55 }); },
};
