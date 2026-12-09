"use client";

import { FRAME_LAYOUT, GRADE_LABEL, RARITY_COLOR, exerciseBySlug, gradeMedal, medalSrc, type Rarity } from "@/lib/config";
import type { CardData, Passive } from "@/lib/engine";
import { Shield, Swords } from "./Icons";
import { CapDot } from "./CombatBits";

const pct = (tenths: number) => `+${(tenths / 10).toFixed(1).replace(".", ",")} %`;

function passiveLines(p: Passive): string[] {
  if (p.type === "ATQ") return [`${pct(p.atqTenths)} ATQ`];
  if (p.type === "DEF") return [`${pct(p.defTenths)} DEF`];
  return [`${pct(p.atqTenths)} ATQ`, `${pct(p.defTenths)} DEF`];
}

export function passiveLabel(p: Passive): string {
  return passiveLines(p).join(" · ") + " du deck";
}

/** Grains de poussière dorée des UR : positions fixes (identiques d'une carte à l'autre, aucun hasard à chaque rendu). */
const DUST = Array.from({ length: 14 }, (_, k) => ({ x: 6 + ((k * 41) % 86), y: 8 + ((k * 29) % 78), s: 0.9 + ((k * 7) % 5) * 0.35, t: -((k * 0.53) % 6) }));

/**
 * `hideStats` : aperçu (Forge) où ATQ et DEF ne sont pas encore tirées.
 * `lazy` : dans les longues grilles, les images ne se chargent qu'en approchant de l'écran.
 */
export function Card({ card, count, holo = true, cap = true, hideStats = false, lazy = false }: {
  card: CardData; count?: number; holo?: boolean; cap?: boolean; hideStats?: boolean; lazy?: boolean;
}) {
  const L = FRAME_LAYOUT[card.rarity];
  const ex = exerciseBySlug(card.exerciseSlug);
  const bandH = (L.statsBottom - L.statsTop) * 144; // en cqw
  const color = RARITY_COLOR[card.rarity as Rarity];
  const top = card.rarity === "UR" || card.rarity === "LR";
  // haut de l'illustration qui déborde (en % de la hauteur) : le cadre LR porte le logo plus bas, on s'arrête dessous
  const popTop = card.rarity === "LR" ? 6.5 : 4.5;
  // UR / LR : le symbole de capacité va en bas à droite, à côté du passif ; sinon à droite du nom
  const capInBand = cap && top && !!card.passive;
  const capByName = cap && !capInBand;
  // effet de rareté, version légère et fixe (grilles, listes) ; la version animée complète est CardFX
  const tier = fxTier(card.rarity);
  return (
    <div
      className={`card r-${card.rarity} ${card.grade ? "graded" : ""} ${holo ? `fxl fxl-${tier} fxl-${card.rarity}` : ""}`}
      style={{ ["--rc" as string]: color, ...(holo ? { ["--fmask" as string]: `url(/assets/frames/${card.rarity}.webp)` } : {}) }}
    >
      <img className="frame" src={`/assets/frames/${card.rarity}.webp`} alt="" draggable={false} decoding="async" loading={lazy ? "lazy" : undefined} />
      {/* C, R, SR : léger fond coloré fixe derrière le personnage (aucune lumière avant SSR) */}
      {(tier === "mat" || tier === "rare") && <span className="artbg" style={{ height: `${L.nameTop * 100 - 9}%` }} aria-hidden />}
      {/* lumière derrière le personnage, à partir de SSR : elle ne colore pas l'illustration */}
      {card.rarity === "LR" && <span className="artveil" aria-hidden />}
      {/* LR : aurore de couleurs qui ondule derrière le personnage */}
      {card.rarity === "LR" && <span className="aurora" style={{ height: `${L.nameTop * 100 - 9}%` }} aria-hidden><i /><i /><i /></span>}
      {(tier === "metal" || tier === "holo") && <span className={`artlight artlight-${card.rarity}`} aria-hidden />}
      {/* UR / LR : rayons de lumière derrière le personnage */}
      {top && <span className={`artrays artrays-${card.rarity}`} style={{ height: `${L.nameTop * 100 - 9}%` }} aria-hidden />}
      {/* UR : poussière dorée qui flotte derrière le personnage */}
      {card.rarity === "UR" && (
        <span className="dust" style={{ height: `${L.nameTop * 100 - 9}%` }} aria-hidden>
          {DUST.map((d, k) => <i key={k} style={{ left: `${d.x}%`, top: `${d.y}%`, width: `${d.s}cqw`, height: `${d.s}cqw`, animationDelay: `${d.t}s` }} />)}
        </span>
      )}
      <img
        className={`art ${top ? "pop" : ""}`}
        src={ex.image}
        alt={ex.name}
        draggable={false}
        decoding="async"
        loading={lazy ? "lazy" : undefined}
        style={{
          // UR / LR : personnage plus grand qui déborde sur le haut du cadre (effet 3D)
          // (s'arrête sous le logo GymDeck pour qu'il reste lisible)
          ...(top ? { top: `${popTop}%`, height: `${L.nameTop * 100 - 1.5 - popTop}%` } : { top: "8.5%", height: `${L.nameTop * 100 - 10}%` }),
          ...(ex.fit ? { transform: `translate(${ex.fit.x ?? 0}%, ${ex.fit.y ?? 0}%) scale(${ex.fit.s ?? 1})` } : {}),
        }}
      />
      <img className="brand" src="/assets/ui/wordmark.webp" alt="" draggable={false} decoding="async" />
      <span className="badge" style={{ color }}>{card.rarity}</span>
      {/* note de Basile : patch posé sur les traits décoratifs de l'en-tête (rien du tout si la carte n'est pas notée) */}
      {card.grade ? <GradePatch grade={card.grade} className="oncard" style={{ left: `${L.gradeX * 100}%`, top: `${L.gradeTop * 100}%` }} /> : null}
      <div
        className={`nameband ${capByName ? "withcap" : ""}`}
        style={{
          top: `${L.nameTop * 100}%`,
          height: `${(L.statsTop - L.nameTop) * 100}%`,
          // avec le symbole de capacité à droite, un nom long passe sur deux lignes au lieu de rétrécir
          ...(capByName
            ? (ex.name.length > 30 ? { fontSize: "5.3cqw" } : ex.name.length > 16 ? { fontSize: "6.2cqw" } : {})
            : (ex.name.length > 30 ? { fontSize: "5.6cqw" } : ex.name.length > 16 ? { fontSize: "6.9cqw", whiteSpace: "nowrap" } : {})),
        }}
      >
        {ex.name}
      </div>
      {capByName && (
        <span className="capslot" style={{ top: `${L.nameTop * 100}%`, height: `${(L.statsTop - L.nameTop) * 100}%` }}>
          <CapDot card={card} />
        </span>
      )}
      <div className={`statband ${capInBand ? "withcap" : ""}`} style={{ top: `${L.statsTop * 100}%`, height: `${(L.statsBottom - L.statsTop) * 100}%`, ["--b" as string]: `${bandH}cqw` }}>
        <div className="stats">
          <Swords style={{ width: `calc(var(--b) * var(--is, .38))`, height: `calc(var(--b) * var(--is, .38))` }} />
          <span className="lab" style={{ fontSize: `calc(var(--b) * var(--ls, .27))` }}>ATQ</span>
          <span className="val" style={{ fontSize: `calc(var(--b) * var(--vs, .44))` }}>{hideStats ? "?" : card.atq}</span>
          <Shield style={{ width: `calc(var(--b) * var(--is, .38))`, height: `calc(var(--b) * var(--is, .38))` }} />
          <span className="lab" style={{ fontSize: `calc(var(--b) * var(--ls, .27))` }}>DEF</span>
          <span className="val" style={{ fontSize: `calc(var(--b) * var(--vs, .44))` }}>{hideStats ? "?" : card.def}</span>
        </div>
        {top && card.passive && (
          <>
            <i className="sep" style={{ background: `linear-gradient(180deg, transparent, ${color} 18%, ${color} 82%, transparent)` }} />
            <div className={`passive ${card.passive.type === "BOTH" ? "both" : ""}`} style={{ ["--pc" as string]: color }}>
              <small>{card.passive.type === "BOTH" ? "PASSIF · DU DECK" : "PASSIF"}</small>
              {passiveLines(card.passive).map((l) => <b key={l}>{l}</b>)}
              {card.passive.type !== "BOTH" && <em>du deck</em>}
            </div>
            {capInBand && <span className="capband"><CapDot card={card} /></span>}
          </>
        )}
      </div>
      {count && count > 1 ? <span className="count">×{count}</span> : null}
    </div>
  );
}

/** Niveau d'effet selon la rareté, de plus en plus spectaculaire (l'ordre C → LR ne change pas). */
export const fxTier = (r: Rarity) => (r === "C" ? "mat" : r === "R" || r === "SR" ? "rare" : r === "SSR" ? "metal" : "holo");

/** Couleur du patch selon la note : bronze 1-3, argent 4-5, bleu 6-7, violet 8, or 9, platine noir 10. */
export const gradeTier = (g: number) => (g >= 10 ? "t10" : g === 9 ? "t9" : g === 8 ? "t8" : g >= 6 ? "t67" : g >= 4 ? "t45" : "t13");

/** Patch de certification : rectangle biseauté, uniquement le chiffre de la note. */
export function GradePatch({ grade, className = "", style }: { grade: number; className?: string; style?: React.CSSProperties }) {
  return (
    <span className={`gpatch ${gradeTier(grade)} ${className}`} style={style} role="img" aria-label={`Note de Basile : ${grade} sur 10 (${GRADE_LABEL[grade]})`} title={`Note ${grade}/10 · ${GRADE_LABEL[grade]}`}>
      <b>{grade}</b>
    </span>
  );
}

/** Grand bandeau de certification (fiche détaillée uniquement) : identité GymDeck, carte, et note dans son patch. */
export function GradeBanner({ card }: { card: CardData }) {
  if (!card.grade) return null;
  return (
    <div className={`gbanner ${gradeTier(card.grade)}`}>
      <div className="gb-l">
        <img src="/assets/ui/wordmark.webp" alt="GymDeck" draggable={false} />
        <span className="gb-cert">Expertisée par Basile</span>
        <b className="gb-name">{exerciseBySlug(card.exerciseSlug).name}</b>
        <span className="gb-sub"><i style={{ color: RARITY_COLOR[card.rarity] }}>{card.rarity}</i> · {GRADE_LABEL[card.grade]}</span>
      </div>
      <GradePatch grade={card.grade} className="big" />
    </div>
  );
}

/** Médaille seule (carte, atelier, règles, listes) : l'image et le chiffre gravé dessus. */
export function Medal({ grade, className = "" }: { grade: number; className?: string }) {
  return (
    <i className={`medal m-${gradeMedal(grade)} ${className}`} aria-hidden>
      <img src={medalSrc(grade)} alt="" draggable={false} decoding="async" />
      <b>{grade}</b>
    </i>
  );
}

export function CardBack() {
  return <img src="/assets/ui/dos-carte.webp" alt="" draggable={false} />;
}
