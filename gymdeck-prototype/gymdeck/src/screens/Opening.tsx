"use client";

import { AnimatePresence, motion, useAnimationControls } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CardBack } from "@/components/Card";
import { CardFX } from "@/components/CardFX";
import { Wordmark } from "@/components/Bits";
import { shareCards } from "@/lib/share";
import { useGame } from "@/components/GameProvider";
import { IconBack } from "@/components/Icons";
import { RARITIES, RARITY_COLOR, type Rarity } from "@/lib/config";
import { haptic, sfx, unlockAudio } from "@/lib/sound";
import { LegendaryFX, LegendSparkles } from "@/components/LegendaryFX";
import { bestDeckIds, deckPower, isTop } from "@/lib/engine";
import type { OwnedCard } from "@/lib/game";
import type { Tab } from "@/app/page";

/* ───────────────────────── Écran d'ouverture ───────────────────────── */

export function Opening({ go }: { go: (t: Tab) => void }) {
  const g = useGame();
  const o = g.opening!;
  // Le tirage est déjà enregistré quand la phase passe à « cards » : l'animation du paquet ne sert qu'à l'habillage.
  const [packDone, setPackDone] = useState(o.phase !== "closed");
  const [dealt] = useState(o.phase === "closed"); // true = on vient d'ouvrir le paquet → la pile de cartes arrive
  const done = useCallback(() => setPackDone(true), []);

  return o.phase === "summary" ? <Summary go={go} /> : !packDone ? <PackStage go={go} onBurst={done} /> : <Cards go={go} dealt={dealt} />;
}

/* ───────────────────────── Le paquet ───────────────────────── */

/** Morceaux d'aluminium arrachés le long de la déchirure (positions fixes : rien d'aléatoire à chaque rendu). */
const SCRAPS = Array.from({ length: 10 }, (_, k) => ({
  x: 18 + ((k * 37) % 64), // départ le long de la ligne, en % de la largeur
  dx: ((k * 53) % 90) - 30,
  dy: -60 - ((k * 41) % 80),
  r: ((k * 67) % 540) - 270,
  s: 4 + ((k * 13) % 6),
  c: ["#d9dee5", "#c8f31d", "#9aa4b1", "#7c3aed", "#eef1f4"][k % 5]!,
  d: (k % 4) * 0.03,
}));
/** Part de la largeur de l'image à parcourir pour déchirer : à peu près toute la largeur du paquet (68 %). */
const TEAR_AT = 0.6;
/** Le doigt peut descendre (ou monter) d'environ 1 cm en déchirant ; au-delà, la déchirure s'annule. */
const MAX_DY = 38;

function PackStage({ go, onBurst }: { go: (t: Tab) => void; onBurst: () => void }) {
  const g = useGame();
  const o = g.opening!;
  // idle → (charge si on touche sans glisser) → tear (le haut s'arrache) → out (les cartes sortent) → gone (le paquet s'en va)
  const [step, setStep] = useState<"idle" | "charge" | "tear" | "out" | "gone">("idle");
  // déchirure au doigt : avancée de 0 à 1 le long du haut du paquet, et décalage vertical du doigt
  const [rip, setRip] = useState(0);
  const [dy, setDy] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const timers = useRef<number[]>([]);
  const drag = useRef<{ x: number; y: number; w: number; moved: boolean; last: number } | null>(null);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  const at = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));

  /** Le haut est arraché : tirage enregistré tout de suite, puis les cartes sortent du paquet, et le paquet s'en va. */
  const tearOpen = () => {
    g.openNow(); // tirage généré et sauvegardé immédiatement, avant l'animation
    setStep("tear"); setRip(1); setDy(0); setMsg(null);
    sfx.tear(); haptic(50);
    at(380, () => { setStep("out"); sfx.burst(); });
    at(1150, () => setStep("gone"));
    at(1600, () => onBurst());
  };

  /** Toucher le paquet sans glisser : il se froisse dans la main, puis le haut se déchire tout seul. */
  const open = () => {
    if (step !== "idle") return;
    unlockAudio();
    setStep("charge");
    sfx.charge(0.75);
    haptic([20, 40, 30, 40]);
    at(750, tearOpen);
  };

  const onDown = (e: React.PointerEvent) => {
    if (step !== "idle") return;
    unlockAudio();
    drag.current = { x: e.clientX, y: e.clientY, w: e.currentTarget.getBoundingClientRect().width, moved: false, last: 0 };
    setMsg(null);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignoré */ }
  };
  const cancel = (text: string | null) => {
    drag.current = null;
    setRip(0); setDy(0);
    if (text) { setMsg(text); sfx.error(); haptic(30); }
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || step !== "idle") return;
    const dx = Math.abs(e.clientX - d.x);
    const ddy = e.clientY - d.y;
    if (dx > 8) d.moved = true;
    if (!d.moved) return;
    // le doigt est descendu (ou monté) trop loin : on lâche, comme un vrai paquet qui glisse des doigts
    if (Math.abs(ddy) > MAX_DY) { cancel("Reste le long du haut du paquet"); return; }
    const p = Math.min(1, dx / (d.w * TEAR_AT));
    setRip(p); setDy(ddy);
    // petits froissements d'aluminium au fil du geste
    if (p - d.last > 0.12) { d.last = p; sfx.rip(); haptic(6); }
    if (p >= 1) { drag.current = null; tearOpen(); }
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d || step !== "idle") return;
    if (!d.moved) { open(); return; }
    cancel(null); // lâché avant la fin : le haut se recolle
  };

  const charging = step === "charge";
  const torn = step === "tear" || step === "out" || step === "gone";
  const front = 16 + rip * 68; // position de la déchirure, en % de la largeur de l'image
  // le paquet suit un peu le doigt (vers le bas ou le haut), le morceau arraché le suit davantage
  const follow = Math.max(-10, Math.min(14, dy * 0.3));

  return (
    <div className="stage">
      <div className="head">
        <button className="backbtn" aria-label="Retour" onClick={() => { g.closeOpening(); go("home"); }}><IconBack width={22} height={22} /></button>
        <Wordmark />
        <span />
      </div>
      <div className="center-copy">
        <h1>Ton booster</h1>
        <p>{step === "idle" ? (rip > 0 ? "Continue jusqu’au bout…" : "Glisse ton doigt le long du haut pour l’ouvrir.") : charging ? "Ça s’ouvre…" : torn ? "Tes cartes !" : ""}</p>
        {o.kind === "welcome2" && <p className="tagline">✦ Booster de bienvenue amélioré</p>}
        {o.kind === "welcome1" && <p className="tagline">✦ Booster de bienvenue</p>}
        {o.kind === "streak" && <p className="tagline">✦ Booster de série amélioré</p>}
      </div>

      <div className="packstage">
        <motion.div
          className="packaura"
          animate={step === "gone" ? { opacity: 0 } : { opacity: [0.3, 0.5, 0.3], scale: [1, 1.05, 1] }}
          transition={step === "gone" ? { duration: 0.4 } : { duration: 3, repeat: Infinity }}
        />

        <motion.button
          className="pack"
          aria-label="Ouvrir le booster"
          disabled={step !== "idle"}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => cancel(null)}
          animate={
            charging ? { rotate: [0, -1.5, 1.5, -2, 2, 0], y: 0, scale: 1.02 }
              : step === "out" ? { y: 0, scale: 1 }
                : step === "gone" ? { y: "18%", scale: 0.96 }
                  : rip > 0 ? { y: follow, rotate: 0, scale: 1 }
                    : { y: [0, -6, 0], rotate: 0, scale: 1 }
          }
          transition={
            charging ? { duration: 0.75, ease: "easeInOut" }
              : step === "gone" ? { duration: 0.45, ease: "easeIn" }
                : rip > 0 ? { type: "spring", stiffness: 500, damping: 35 }
                  : step === "idle" ? { duration: 2.8, repeat: Infinity, ease: "easeInOut" }
                    : { duration: 0.3 }
          }
        >
          <div className="tearwrap">
            {/* les cartes, rangées dans le paquet : elles sortent par le haut une fois l'aluminium arraché */}
            <motion.div
              className="packcards"
              initial={false}
              animate={step === "out" || step === "gone" ? { y: "-62%" } : { y: 0 }}
              transition={{ duration: 0.65, ease: [0.25, 0.8, 0.3, 1] }}
            >
              {[2, 1, 0].map((k) => (
                <span key={k} style={{ translate: `${k * 1.5}% ${-k * 1.2}%`, rotate: `${(k - 1) * 1.2}deg` }}><CardBack /></span>
              ))}
            </motion.div>
            {/* corps du paquet : il cache les cartes, puis glisse vers le bas et disparaît */}
            <motion.img
              className="tbody"
              src="/assets/ui/booster.webp"
              alt="Booster"
              draggable={false}
              animate={step === "gone" ? { y: "70%", opacity: 0 } : { y: 0, opacity: 1 }}
              transition={{ duration: 0.45, ease: "easeIn" }}
            />
            {/* haut du paquet, partie pas encore déchirée (à droite du doigt) */}
            {!torn && (
              <img className="tflap" src="/assets/ui/booster.webp" alt="" draggable={false}
                style={{ clipPath: `inset(0 0 79% ${front}%)` }} />
            )}
            {/* partie déjà arrachée (à gauche du doigt) : elle se soulève et suit le doigt, puis s'envole */}
            <motion.img
              className="tflap"
              src="/assets/ui/booster.webp"
              alt=""
              draggable={false}
              style={{ clipPath: torn ? "inset(0 0 79% 0)" : `inset(0 ${100 - front}% 79% 0)`, ["--ox" as string]: `${front}%` }}
              animate={torn ? { y: -150, x: 70, rotate: 28, opacity: 0 } : { y: dy * 0.35 - rip * 6, x: 0, rotate: -rip * 9, opacity: 1 }}
              transition={torn ? { duration: 0.55, ease: [0.2, 0.7, 0.3, 1] } : { type: "spring", stiffness: 520, damping: 34 }}
            />
            {/* repère : fine barre rouge-orangé + petite flèche qui glisse */}
            {step === "idle" && rip === 0 && <span className="tearbar" aria-hidden><i /></span>}
            {/* bord argenté de l'aluminium déchiré */}
            {!torn && rip > 0 && <span className="tedge" aria-hidden style={{ width: `${rip * 68}%` }} />}
            {/* petits morceaux d'aluminium */}
            {step === "tear" && SCRAPS.map((s, k) => (
              <motion.i
                key={k}
                className="scrap"
                style={{ left: `${s.x}%`, width: s.s, height: s.s * 0.7, background: s.c }}
                initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
                animate={{ x: s.dx, y: [0, s.dy, s.dy + 120], rotate: s.r, opacity: [1, 1, 0] }}
                transition={{ duration: 0.9, delay: s.d, ease: "easeOut", times: [0, 0.45, 1] }}
              />
            ))}
          </div>
        </motion.button>
        <AnimatePresence>
          {msg && (
            <motion.div className="tearmsg" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>{msg}</motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="count-label">5 cartes à découvrir.</div>
    </div>
  );
}

/* ───────────────────────── Les cartes ───────────────────────── */

const PARTICLES: Record<Rarity, number> = { C: 0, R: 7, SR: 12, SSR: 18, UR: 30, LR: 46 };

function Burst({ rarity, size }: { rarity: Rarity; size: number }) {
  const color = RARITY_COLOR[rarity];
  const top = isTop(rarity);
  const parts = useMemo(
    () => Array.from({ length: PARTICLES[rarity] }, (_, k) => {
      const a = (k / PARTICLES[rarity]) * Math.PI * 2 + Math.random() * 0.4;
      const d = size * (0.7 + Math.random() * (top ? 1.0 : 0.6));
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, s: 5 + Math.random() * (top ? 9 : 6), t: 0.7 + Math.random() * 0.6, white: k % 3 === 0 };
    }),
    [rarity, size, top],
  );
  return (
    <div className="burst" aria-hidden>
      {/* explosion de lumière de la couleur de la rareté, à chaque carte */}
      <motion.i
        className="glow"
        style={{ width: size * 1.6, height: size * 1.6, marginLeft: -size * 0.8, marginTop: -size * 0.8, background: `radial-gradient(closest-side, #fff, ${color} 38%, transparent 72%)` }}
        initial={{ scale: 0.3, opacity: 0.95 }}
        animate={{ scale: top ? 1.8 : 1.3, opacity: 0 }}
        transition={{ duration: top ? 1.1 : 0.75, ease: "easeOut" }}
      />
      <motion.i
        className="ring"
        style={{ borderColor: color, boxShadow: `0 0 24px ${color}` }}
        initial={{ scale: 0.3, opacity: 0.95 }}
        animate={{ scale: top ? 2.7 : 1.7, opacity: 0 }}
        transition={{ duration: top ? 0.95 : 0.65, ease: "easeOut" }}
      />
      {top && (
        <motion.i
          className="ring"
          style={{ borderColor: "#fff" }}
          initial={{ scale: 0.2, opacity: 0.9 }}
          animate={{ scale: 2.1, opacity: 0 }}
          transition={{ duration: 0.7, delay: 0.1, ease: "easeOut" }}
        />
      )}
      {parts.map((p, k) => (
        <motion.i
          key={k}
          className="spark"
          style={{ width: p.s, height: p.s, background: p.white ? "#fff" : color, boxShadow: `0 0 10px ${color}` }}
          initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
          animate={{ x: p.x, y: p.y, opacity: 0, scale: 0.2 }}
          transition={{ duration: p.t, ease: "easeOut" }}
        />
      ))}
    </div>
  );
}

/**
 * Révélation d'une UR ou d'une LR : un éclair doré tombe du haut de l'écran sur la carte (il clignote comme un vrai éclair),
 * puis une explosion de lumière blanche et dorée envahit tout l'écran et retombe. Uniquement or et blanc.
 * Les bords sont toujours flous ou hors de l'écran : aucun rectangle visible.
 */
const BOLT = "M53 0 L47 22 L56 30 L44 52 L54 60 L46 80 L51 100";
const FORK = "M47 22 L36 34 M44 52 L60 66";
function GoldStrike({ big }: { big: boolean }) {
  return (
    <div className="strike" aria-hidden>
      <motion.svg
        className="bolt"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        initial={{ opacity: 0 }}
        animate={{ opacity: [0, 1, 0.2, 1, 0.6, 0] }}
        transition={{ duration: big ? 0.6 : 0.45, times: [0, 0.1, 0.25, 0.4, 0.7, 1] }}
      >
        <path className="glow" d={BOLT} />
        <path className="glow thin" d={FORK} />
        <path className="core" d={BOLT} />
        <path className="core thin" d={FORK} />
      </motion.svg>
      <motion.i
        className="boom"
        initial={{ scale: 0.04, opacity: 0 }}
        animate={{ scale: [0.04, 0.5, 1], opacity: [0, 1, 0] }}
        transition={{ duration: big ? 1.6 : 1.1, delay: 0.16, times: [0, 0.3, 1], ease: "easeOut" }}
      />
      {[0, 1].map((k) => (
        <motion.i
          key={k}
          className={`wave ${k ? "white" : ""}`}
          initial={{ scale: 0.15, opacity: 0 }}
          animate={{ scale: big ? 3.4 : 2.6, opacity: [0, 1, 0] }}
          transition={{ duration: big ? 1.2 : 0.9, delay: 0.2 + k * 0.12, ease: "easeOut" }}
        />
      ))}
    </div>
  );
}

/** Fissures lumineuses qui s'ouvrent sur le dos d'une carte légendaire, pendant le suspense. */
const CRACKS = [
  "M50 8 L46 24 L54 34 L44 52 L52 66 L47 82 L51 96",
  "M46 24 L30 30 L22 44",
  "M54 34 L70 38 L80 30",
  "M44 52 L28 60 L18 74",
  "M52 66 L68 72 L76 88",
  "M47 82 L36 90",
];
function Cracks() {
  return (
    <svg className="cracks" viewBox="0 0 100 144" preserveAspectRatio="none" aria-hidden>
      {CRACKS.map((d, k) => (
        <motion.path
          key={k}
          d={d}
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: k === 0 ? 0.9 : 0.5, delay: k === 0 ? 0.2 : 0.55 + k * 0.17, ease: "easeIn" }}
        />
      ))}
    </svg>
  );
}

function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, box] as const;
}

function Cards({ go, dealt }: { go: (t: Tab) => void; dealt: boolean }) {
  const g = useGame();
  const o = g.opening!;
  const cards = useMemo(
    () => o.cardIds.map((id) => g.player.cards.find((c) => c.id === id)).filter((c): c is OwnedCard => !!c),
    [o.cardIds, g.player.cards],
  );
  const n = cards.length;
  const [idx, setIdx] = useState(Math.min(o.index, Math.max(0, n - 1)));
  const [shown, setShown] = useState<boolean[]>(o.revealed);
  const [charging, setCharging] = useState<number | null>(null);
  const [legend, setLegend] = useState<"charge" | "boom" | null>(null); // cinématique d'une carte LR
  const [fx, setFx] = useState<{ i: number; key: number } | null>(null);
  const [intro, setIntro] = useState(dealt);
  const [dragX, setDragX] = useState(0);
  // Cartes déjà passées : elles sont parties à gauche (-1) ou à droite (1) de la pile.
  const [flyDir, setFlyDir] = useState<number[]>(() => o.cardIds.map(() => -1));
  const [holding, setHolding] = useState<number | null>(null); // doigt posé longtemps sur une carte : on voit sa couleur
  const [tilt, setTilt] = useState({ x: 0, y: 0 }); // inclinaison de la carte sous le doigt, entre -1 et 1
  const holdTimer = useRef<number | null>(null);
  const timers = useRef<number[]>([]);
  const shakeCtl = useAnimationControls();
  const [area, box] = useBox<HTMLDivElement>();
  const later = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));

  useEffect(() => { if (dealt) sfx.place(); }, [dealt]);
  // en quittant l'écran, plus aucun son ni effet en retard
  useEffect(() => () => { timers.current.forEach((t) => window.clearTimeout(t)); if (holdTimer.current) window.clearTimeout(holdTimer.current); }, []);

  useEffect(() => {
    if (!intro) return;
    const t = setTimeout(() => setIntro(false), 650);
    return () => clearTimeout(t);
  }, [intro]);

  // Taille des cartes : on remplit la zone sans jamais dépasser 72 % de la largeur ni sa hauteur (avec la place de la pile).
  const cardW = Math.max(120, Math.min(box.w * 0.72, ((box.h - 40) / 1.44)));
  const cardH = cardW * 1.44;
  const step = cardW * 1.0;

  const goTo = useCallback((i: number) => {
    const next = Math.max(0, Math.min(n - 1, i));
    if (next !== idx) sfx.slide();
    setIdx(next);
    g.setIndex(next);
  }, [n, g, idx]);

  const flipNow = (i: number) => {
    setShown((s) => s.map((v, k) => (k === i ? true : v)));
    setFx({ i, key: Date.now() });
    const r = cards[i]!.rarity;
    sfx.flip();
    if (r === "LR") {
      sfx.legendary();
      setLegend("boom");
      later(3000, () => setLegend(null));
    } else {
      later(isTop(r) ? 260 : 130, () => sfx.reveal(r));
    }
    if (isTop(r)) {
      haptic([40, 40, 80]);
      const big = r === "LR";
      void shakeCtl.start({ x: big ? [0, -16, 16, -13, 13, -9, 9, -5, 5, 0] : [0, -9, 9, -7, 7, -4, 4, 0], y: big ? [0, 7, -7, 5, -5, 2, 0] : 0, transition: { duration: big ? 0.8 : 0.5 } }); // l'écran tremble
    }
  };

  /**
   * Suspense avant une UR ou une LR, carte encore face cachée :
   * UR : le dos tremble et une lumière dorée s'échappe des bords (≈ 1 s) ;
   * LR : le dos se fissure, la lumière est aspirée, puis explosion (≈ 1,9 s). Un toucher passe le suspense.
   */
  const pending = useRef<{ t: number; finish: () => void } | null>(null);
  const doReveal = (i: number) => {
    if (charging !== null || shown[i]) return;
    g.reveal(i); // enregistré tout de suite : si on quitte, la carte reste révélée
    const r = cards[i]!.rarity;
    if (!isTop(r)) { flipNow(i); return; }
    setCharging(i);
    const finish = () => { pending.current = null; setCharging(null); setLegend(null); flipNow(i); };
    if (r === "LR") {
      setLegend("charge"); sfx.legendCharge();
      haptic([30, 60, 30, 60, 30, 60, 40, 40, 40, 40, 80]);
    } else {
      sfx.heartbeat();
      haptic([30, 90, 30, 90, 60]);
    }
    const t = window.setTimeout(finish, r === "LR" ? 1900 : 1000);
    timers.current.push(t);
    pending.current = { t, finish };
  };
  /** Toucher pendant le suspense : la carte se retourne tout de suite. */
  const skipCharge = () => {
    const p = pending.current;
    if (!p) return;
    window.clearTimeout(p.t);
    p.finish();
  };

  // Comme dans Pokémon : la carte qui arrive sur le dessus de la pile se retourne toute seule (un seul geste par carte).
  const revealRef = useRef(doReveal);
  revealRef.current = doReveal;
  useEffect(() => {
    if (intro || charging !== null || shown[idx]) return;
    const t = window.setTimeout(() => revealRef.current(idx), 200);
    return () => window.clearTimeout(t);
  }, [idx, intro, charging, shown]);

  /** La carte du dessus quitte la pile (vers la gauche ou la droite) : la suivante, derrière, passe devant. */
  const advance = (dir: number) => {
    if (idx < n - 1) {
      setFlyDir((f) => f.map((v, k) => (k === idx ? dir : v)));
      goTo(idx + 1);
      return;
    }
    sfx.good();
    g.finishOpening();
  };

  /** Toucher ou glisser la carte du dessus : la révéler si elle est cachée, sinon passer à celle de derrière. */
  const act = (dir: number) => {
    if (charging !== null) return skipCharge();
    if (!shown[idx]) return doReveal(idx);
    advance(dir);
  };
  const tap = () => act(-1);

  const revealAll = () => {
    if (charging !== null) return;
    g.revealAll();
    sfx.flip();
    setShown(cards.map(() => true));
  };

  // Clavier (ordinateur) : flèches pour naviguer, Entrée / espace pour toucher la carte.
  const keys = useRef({ act, goTo, idx });
  keys.current = { act, goTo, idx };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keys.current;
      if (e.key === "ArrowRight") k.act(1);
      else if (e.key === "ArrowLeft") k.act(-1);
      else if (e.key === "Backspace") k.goTo(k.idx - 1);
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); k.act(-1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* Gestes : toucher = tap ; glisser = changer de carte. Géré à la main pour que les deux ne se gênent jamais. */
  const press = useRef<{ x: number; t: number; i: number | null; moved: boolean } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
    press.current = { x: e.clientX, t: Date.now(), i: el ? Number(el.dataset.i) : null, moved: false };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignoré */ }
    unlockAudio();
    const target = el ? Number(el.dataset.i) : idx;
    if (holdTimer.current) window.clearTimeout(holdTimer.current);
    if (target === idx && charging === null) {
      // appui long sur une carte face cachée : sa couleur de rareté se met à briller autour du dos
      holdTimer.current = window.setTimeout(() => {
        if (press.current && !press.current.moved) {
          setHolding(idx);
          haptic(14);
        }
      }, 230);
    }
    tiltFrom(e);
  };
  const tiltFrom = (e: React.PointerEvent) => {
    const r = area.current?.getBoundingClientRect();
    if (!r || press.current?.moved) return;
    const tx = (e.clientX - r.left - r.width / 2) / (cardW / 2);
    const ty = (e.clientY - r.top - r.height / 2) / (cardH / 2);
    setTilt({ x: Math.max(-1, Math.min(1, tx)), y: Math.max(-1, Math.min(1, ty)) });
  };
  const endPress = () => {
    if (holdTimer.current) window.clearTimeout(holdTimer.current);
    setHolding(null);
    setTilt({ x: 0, y: 0 });
  };
  const onMove = (e: React.PointerEvent) => {
    const p = press.current;
    if (!p || charging !== null) return;
    const dx = e.clientX - p.x;
    if (Math.abs(dx) > 10) { p.moved = true; endPress(); }
    if (p.moved) setDragX(Math.max(-step, Math.min(step, dx)));
    else tiltFrom(e);
  };
  const onUp = (e: React.PointerEvent) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    const dx = e.clientX - p.x;
    setDragX(0);
    endPress();
    if (p.moved) {
      const v = dx / Math.max(1, Date.now() - p.t); // px/ms
      // glisser vers la gauche ou la droite : la carte part de ce côté
      if (Math.abs(dx) > step * 0.22 || Math.abs(v) > 0.45) act(dx < 0 ? -1 : 1);
    } else {
      tap(); // un appui n'importe où sur la pile compte comme un appui sur la carte du dessus
    }
  };
  const onCancel = () => { press.current = null; setDragX(0); endPress(); };

  const allShown = shown.length > 0 && shown.every(Boolean);
  const cur = cards[idx];
  const curShown = !!shown[idx];
  const curTop = !!cur && isTop(cur.rarity);

  const hint = legend === "boom" ? "" // le mot LÉGENDAIRE prend la place du texte d'aide
    : charging !== null
    ? (cards[charging]?.rarity === "LR" ? "Quelque chose arrive…" : "Attention…")
    : !curShown
      ? "La carte se retourne…"
      : idx < n - 1
        ? "Touche ou glisse pour la suivante"
        : "Touche ou glisse pour voir ton butin";

  return (
    <div className="stage">
      <div className="head">
        <button className="backbtn" aria-label="Retour" onClick={() => { g.closeOpening(); go("home"); }}><IconBack width={22} height={22} /></button>
        <Wordmark />
        <div className="counter">{idx + 1}<small>/{n}</small></div>
      </div>

      <div className="hintline" aria-live="polite">
        <AnimatePresence mode="wait">
          <motion.div
            key={hint}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
          >
            {hint}
          </motion.div>
        </AnimatePresence>
      </div>

      <motion.div
        className="deal"
        animate={shakeCtl}
        ref={area}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
      >
        {cardW > 0 && cards.map((c, i) => {
          const d = i - idx;
          const isCur = d === 0;
          const color = RARITY_COLOR[c.rarity];
          const top = isTop(c.rarity);
          const isShown = !!shown[i];
          return (
            <motion.div
              key={c.id}
              data-i={i}
              className="dealcard"
              role="button"
              aria-label={`Carte ${i + 1} sur ${n}${isShown ? "" : ", face cachée"}`}
              style={{
                width: cardW, height: cardH, marginLeft: -cardW / 2, marginTop: -cardH / 2,
                // pile : la carte du dessus devant, les suivantes derrière ; les cartes passées s'envolent par-dessus
                zIndex: d < 0 ? 40 : 30 - d * 2, pointerEvents: isCur ? "auto" : "none",
              }}
              initial={dealt ? { x: 0, y: -cardH * 0.12, scale: 0.86, opacity: 0, rotate: 0 } : false}
              animate={
                d < 0
                  ? { x: flyDir[i]! * (box.w / 2 + cardW), y: -cardH * 0.08, rotate: flyDir[i]! * 24, scale: 0.95, opacity: 0 }
                  : {
                    x: isCur ? dragX : 0,
                    y: -d * cardH * 0.05, // les cartes de derrière dépassent au-dessus
                    rotate: isCur ? dragX * 0.06 : 0,
                    scale: 1 - d * 0.05,
                    opacity: d > 3 ? 0 : 1,
                  }
              }
              transition={
                dragX !== 0 && !intro
                  ? { duration: 0 }
                  : { type: "spring", stiffness: 240, damping: 26, delay: intro ? i * 0.03 : 0 }
              }
            >
              {/* halo de rareté */}
              <motion.span
                className={`aura ${c.rarity === "LR" ? "lr" : ""}`}
                style={{ background: color }}
                animate={{
                  opacity: charging === i ? [0.2, 0.95, 0.4, 1]
                    : isShown ? (c.rarity === "LR" ? [0.45, 0.85, 0.45] : c.rarity === "UR" ? [0.2, 0.38, 0.2] : 0.35) : 0,
                  scale: charging === i ? [1, 1.25, 1.1, 1.35] : 1,
                }}
                transition={
                  charging === i ? { duration: c.rarity === "LR" ? 1.9 : 1, ease: "easeIn" }
                    : isShown && top ? { duration: 2.2, repeat: Infinity, ease: "easeInOut" }
                      : { duration: 0.5 }
                }
              />

              <motion.div
                className="shake"
                style={{ transformPerspective: 900 }}
                animate={
                  charging === i ? (c.rarity === "LR"
                    ? { x: 0, y: [0, -6, -16, -26], scale: [1, 1.04, 1.1, 1.2], rotate: [0, -3, 2.5, -1.5, 0], rotateY: [0, 10, -8, 0], rotateX: 0 }
                    : { x: [0, -5, 5, -7, 7, -9, 9, -5, 5, 0], y: -8, scale: 1.1, rotate: 0, rotateX: 0, rotateY: 0 })
                    : { x: 0, y: 0, rotate: 0, scale: isCur && holding !== null ? 1.04 : 1, rotateY: isCur ? tilt.x * 14 : 0, rotateX: isCur ? -tilt.y * 14 : 0 }
                }
                transition={charging === i ? { duration: c.rarity === "LR" ? 1.9 : 1.05, ease: "easeIn" } : { type: "spring", stiffness: 260, damping: 20 }}
              >
                <motion.div
                  className="flipper"
                  animate={{ rotateY: isShown ? 180 : 0 }}
                  initial={false}
                  // les grandes raretés se retournent plus lentement
                  transition={{ duration: c.rarity === "LR" ? 1.2 : top ? 0.85 : 0.42, ease: [0.2, 0.8, 0.2, 1] }}
                >
                  <div className="face back">
                    <CardBack />
                    {/* suspense : la lumière s'échappe des bords (UR), le dos se fissure (LR) */}
                    {charging === i && <span className={`leak ${c.rarity === "LR" ? "lr" : ""}`} style={{ ["--rc" as string]: color }} aria-hidden />}
                    {charging === i && c.rarity === "LR" && <Cracks />}
                  </div>
                  <div className="face front">
                    <CardFX card={c} tilt={false} />
                    {/* reflet qui balaie la carte au moment où elle se retourne */}
                    {fx?.i === i && <span key={fx.key} className="sheenwrap" aria-hidden><i className={`flipsheen ${top ? "top" : ""}`} /></span>}
                  </div>
                </motion.div>
              </motion.div>

              {fx?.i === i && <Burst key={fx.key} rarity={c.rarity} size={cardW * 0.8} />}
              {isCur && isShown && c.rarity === "LR" && <LegendSparkles cardW={cardW} />}

              {isCur && isShown && o.isNew?.[i] !== undefined && (
                <motion.span
                  className={`newtag ${o.isNew[i] ? "yes" : ""}`}
                  initial={{ scale: 0, y: 10 }}
                  animate={{ scale: 1, y: 0 }}
                  transition={{ type: "spring", stiffness: 400, damping: 18, delay: fx?.i === i ? (top ? 0.9 : 0.5) : 0 }}
                >
                  {o.isNew[i] ? "NOUVEAU !" : "DOUBLON"}
                </motion.span>
              )}
            </motion.div>
          );
        })}

        {/* l'écran s'assombrit pendant le suspense d'une UR / LR */}
        <motion.div className="dimmer" initial={false} animate={{ opacity: charging !== null ? 1 : 0 }} transition={{ duration: 0.4 }} />

        {/* cinématique de la carte légendaire */}
        <LegendaryFX phase={legend} cardW={cardW} />

        {/* UR / LR : éclair doré qui frappe la carte, puis explosion de lumière or et blanc sur tout l'écran */}
        {fx && isTop(cards[fx.i]!.rarity) && <GoldStrike key={fx.key} big={cards[fx.i]!.rarity === "LR"} />}
      </motion.div>

      <div className="rarityline">
        {curShown && cur && (
          <motion.span key={cur.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} style={{ color: RARITY_COLOR[cur.rarity] }}>
            {cur.rarity === "LR" ? <span className="rbw">✦ LÉGENDAIRE · passif débloqué ✦</span> : curTop ? `✦ Carte ${cur.rarity} · passif débloqué ✦` : `Carte ${cur.rarity}`}
          </motion.span>
        )}
      </div>

      <div className="dots">
        {cards.map((c, i) => (
          <button
            key={c.id}
            aria-label={`Aller à la carte ${i + 1}`}
            className={i === idx ? "on" : ""}
            style={shown[i] ? { background: RARITY_COLOR[c.rarity], borderColor: RARITY_COLOR[c.rarity] } : undefined}
            onClick={() => charging === null && goTo(i)}
          />
        ))}
      </div>

      {allShown ? (
        <button className="btn primary" onClick={() => g.finishOpening()}>Voir mon butin</button>
      ) : (
        <button className="btn ghost small" onClick={revealAll} disabled={charging !== null}>Tout révéler</button>
      )}
    </div>
  );
}

/* ───────────────────────── Le butin ───────────────────────── */

function Summary({ go }: { go: (t: Tab) => void }) {
  const g = useGame();
  const o = g.opening!;
  const cards = o.cardIds.map((id) => g.player.cards.find((c) => c.id === id)).filter((c): c is OwnedCard => !!c);
  const newCount = (o.isNew ?? []).filter(Boolean).length;
  const counts = RARITIES.map((r) => ({ r, n: cards.filter((c) => c.rarity === r).length })).filter((x) => x.n > 0).reverse();
  const nextBooster = g.player.boosters[0];

  const deckFull = g.player.deck.length >= 5;
  const gain = useMemo(() => {
    const best = bestDeckIds(g.player.cards);
    const bestCards = best.map((id) => g.player.cards.find((c) => c.id === id)!);
    return deckPower(bestCards) - deckPower(g.deckCards);
  }, [g.player.cards, g.deckCards]);
  const deckNudge = !deckFull ? "Compose ton deck" : gain > 0 ? `Améliorer mon deck (+${gain})` : null;

  return (
    <div className="stage scroll">
      <div className="head">
        <span />
        <Wordmark />
        <span />
      </div>
      <div className="center-copy">
        <h1>Ton butin</h1>
        <p>
          {newCount > 0 ? <><b style={{ color: "var(--lime)" }}>{newCount} nouvelle{newCount > 1 ? "s" : ""} carte{newCount > 1 ? "s" : ""}</b> pour ta collection</> : "Que des doublons cette fois"}
        </p>
        {o.pityTriggered && <p className="tagline">✦ Garantie UR déclenchée</p>}
      </div>

      <div className="loot">
        {cards.map((c, i) => (
          <motion.div
            key={c.id}
            className="lootcell"
            style={{ ["--lc" as string]: RARITY_COLOR[c.rarity] }}
            initial={{ opacity: 0, y: 28, scale: 0.8 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 22, delay: 0.08 * i }}
          >
            <div className={`lootcard ${isTop(c.rarity) ? "top" : ""}`}><CardFX card={c} tilt={false} /></div>
            {o.isNew && <span className={`lt ${o.isNew[i] ? "yes" : ""}`}>{o.isNew[i] ? "NOUVEAU" : "DOUBLON"}</span>}
          </motion.div>
        ))}
      </div>

      <div className="rarsum">
        {counts.map(({ r, n }) => (
          <span key={r} style={{ color: RARITY_COLOR[r] }}>{n} × {r}</span>
        ))}
      </div>

      {o.guest ? (
        <div className="acts-col">
          <p className="guestcta">Crée ton compte pour garder ces cartes et ouvrir 2 boosters de plus</p>
          <button className="btn primary" onClick={() => g.closeOpening()}>Créer mon compte</button>
        </div>
      ) : (
      <div className="acts-col">
        {nextBooster && (
          <button className="btn primary" onClick={() => g.startOpening(nextBooster.id)}>
            Booster suivant ({g.player.boosters.length})
          </button>
        )}
        {deckNudge && (
          <button className={`btn ${nextBooster ? "ghost" : "primary"} small`} onClick={() => { g.closeOpening(); go("gymdeck"); }}>{deckNudge}</button>
        )}
        <button className="btn ghost small" onClick={async () => g.say(await shareCards(cards, g.player.name ?? "Joueur"))}>Partager mon tirage</button>
        <button className="btn ghost small" onClick={() => { g.closeOpening(); go("collection"); }}>Voir ma collection</button>
        <button className="link center" onClick={() => { g.closeOpening(); go("home"); }}>Retour à l’accueil</button>
      </div>
      )}
    </div>
  );
}
