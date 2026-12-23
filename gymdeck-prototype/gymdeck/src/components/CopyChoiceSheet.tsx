"use client";

import { useGame } from "./GameProvider";
import { Sheet } from "./Sheet";
import type { PlayerState } from "@/lib/game";

const when = (ms: number) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));

function Copy({ title, at, p, onKeep }: { title: string; at: number; p: PlayerState; onKeep: () => void }) {
  const row = { padding: "5px 0" };
  return (
    <div className="panel" style={{ marginBottom: 10 }}>
      <b>{title}</b>
      <div className="kv" style={row}><span>Dernière partie</span><b>{when(at)}</b></div>
      <div className="kv" style={row}><span>Cartes</span><b>{p.cards.length}</b></div>
      <div className="kv" style={row}><span>GC</span><b>{p.gc.toLocaleString("fr-FR")}</b></div>
      <div className="kv" style={{ ...row, borderBottom: 0 }}><span>Séances validées</span><b>{p.sessionsValidated}</b></div>
      <button className="btn ghost small" style={{ marginTop: 8 }} onClick={onKeep}>Garder celle-ci</button>
    </div>
  );
}

/** Le joueur a joué ici sans réseau ET sur un autre appareil : il choisit la partie à garder (pas de fermeture sans réponse). */
export function CopyChoiceSheet() {
  const g = useGame();
  const c = g.copyChoice;
  if (!c) return null;
  return (
    <Sheet onClose={() => undefined} label="Choisir la partie à garder">
      <div className="sheet-title">Quelle partie garder ?</div>
      <p>Tu as joué sur ce téléphone et sur un autre appareil. On ne peut en garder qu’une : l’autre sera effacée.</p>
      <Copy title="Sur ce téléphone" at={c.localAt} p={g.player} onKeep={() => { g.chooseCopy("local"); g.say("Partie de ce téléphone gardée"); }} />
      <Copy title="En ligne (autre appareil)" at={Date.parse(c.updatedAt)} p={c.remote} onKeep={() => { g.chooseCopy("cloud"); g.say("Partie en ligne gardée"); }} />
    </Sheet>
  );
}
