"use client";

import { useState } from "react";
import { useGame } from "@/components/GameProvider";
import { checkNewPassword } from "@/lib/recovery";

/** Retour du lien « mot de passe oublié » : nouveau mot de passe, ou nouvel e-mail si le lien ne marche plus. */
export function NewPassword() {
  const g = useGame();
  const r = g.recovery;
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [email, setEmail] = useState(g.recovery?.email ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!r) return null;

  const run = async (fn: () => Promise<string | null>, ok?: string) => {
    if (busy) return;
    setErr(null); setInfo(null); setBusy(true);
    try { const e = await fn(); if (e) setErr(e); else if (ok) setInfo(ok); } finally { setBusy(false); }
  };
  const save = () => {
    const e = checkNewPassword(pw, pw2);
    if (e) { setErr(e); return; }
    void run(() => g.setNewPassword(pw));
  };
  const resend = () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) { setErr("Adresse e-mail invalide."); return; }
    void run(() => g.resetPassword(email), "E-mail envoyé : ouvre le lien le plus récent, il ne marche qu’une fois.");
  };
  const messages = (
    <>
      {err && <span className="autherr" role="alert">{err}</span>}
      {info && <span className="authinfo" role="status">{info}</span>}
    </>
  );

  return (
    <div className="onboard">
      <img className="logohero wm" src="/assets/ui/wordmark.webp" alt="GymDeck" draggable={false} />
      {r.step === "loading" && <><h1>Nouveau mot de passe</h1><p className="obsub" role="status">Vérification du lien…</p></>}

      {r.step === "form" && (
        <>
          <h1>Nouveau mot de passe</h1>
          <p className="obsub">Pour le compte {r.email}</p>
          <form className="authform" onSubmit={(e) => { e.preventDefault(); save(); }}>
            <input type="email" value={r.email} autoComplete="username" readOnly hidden />
            <div className="field">
              <label htmlFor="npw">Nouveau mot de passe</label>
              <input id="npw" type="password" value={pw} autoComplete="new-password" placeholder="8 caractères minimum" onChange={(e) => { setPw(e.target.value); setErr(null); }} />
            </div>
            <div className="field">
              <label htmlFor="npw2">Encore une fois</label>
              <input id="npw2" type="password" value={pw2} autoComplete="new-password" placeholder="Le même mot de passe" onChange={(e) => { setPw2(e.target.value); setErr(null); }} />
            </div>
            {messages}
            <button className="btn primary" type="submit" disabled={busy}>{busy ? "…" : "Enregistrer"}</button>
          </form>
        </>
      )}

      {r.step === "done" && (
        <>
          <h1>Mot de passe changé</h1>
          <p className="obsub" role="status">C’est fait : utilise ton nouveau mot de passe pour te connecter.</p>
          {messages}
          <button className="btn primary" disabled={busy} onClick={() => void run(() => g.finishRecovery())}>{busy ? "…" : "Retrouver ma partie"}</button>
        </>
      )}

      {r.step === "expired" && (
        <>
          <h1>Lien expiré</h1>
          <p className="obsub">Ce lien a expiré ou a déjà servi. Demande un nouvel e-mail.</p>
          <form className="authform" onSubmit={(e) => { e.preventDefault(); resend(); }}>
            <div className="field">
              <label htmlFor="remail">E-mail</label>
              <input id="remail" type="email" inputMode="email" value={email} autoComplete="email" placeholder="toi@exemple.fr" onChange={(e) => { setEmail(e.target.value); setErr(null); }} />
            </div>
            {messages}
            <button className="btn primary" type="submit" disabled={busy}>{busy ? "…" : "Recevoir un nouvel e-mail"}</button>
          </form>
          <button className="textbtn" onClick={() => g.leaveRecovery()}>Retour à GymDeck</button>
        </>
      )}

      {r.step === "offline" && (
        <>
          <h1>Pas de connexion</h1>
          <p className="obsub">Impossible de vérifier ton lien. Vérifie ta connexion, puis réessaie.</p>
          <button className="btn primary" onClick={() => window.location.reload()}>Réessayer</button>
          <button className="textbtn" onClick={() => g.leaveRecovery()}>Retour à GymDeck</button>
        </>
      )}
    </div>
  );
}
