"use client";

import { Sheet } from "./Sheet";
import { NEWS, markNewsSeen } from "@/lib/news";

/** Fenêtre « Nouveautés » : la dernière mise à jour (ou toutes, depuis le profil). */
export function NewsSheet({ onClose, all = false }: { onClose: () => void; all?: boolean }) {
  const list = all ? NEWS : NEWS.slice(0, 1);
  const close = () => { markNewsSeen(); onClose(); };
  return (
    <Sheet onClose={close} label="Nouveautés">
      <div className="sheet-title">Nouveautés</div>
      {list.map((n) => (
        <div className="news" key={n.id}>
          <div className="news-head"><b>{n.title}</b><small>{n.date}</small></div>
          <ul className="rules">{n.items.map((it) => <li key={it}>{it}</li>)}</ul>
        </div>
      ))}
      <button className="btn primary small" onClick={close}>Super</button>
    </Sheet>
  );
}
