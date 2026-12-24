// Rejoue les parcours de compte dans un vrai navigateur (Edge), avec un FAUX serveur Supabase local :
// aucun vrai compte, aucune vraie donnée. Usage : npm run parcours (compile le site, puis lance les essais).
import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const API = 54991, WEB = 3991, SITE = `http://localhost:${WEB}`;
const OUT = process.env.CAPTURES ?? "captures/parcours";
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────── faux Supabase : comptes, sessions et table player_saves, avec les mêmes règles d'accès ─────────
const users = new Map(), saves = new Map(), access = new Map(), refresh = new Map(), mails = [];
const mode = { down: new Set(), dropReply: new Set(), ttl: new Map() }; // réglages par joueur
let n = 0;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const pub = (u) => ({ id: u.id, email: u.email, aud: "authenticated", role: "authenticated", user_metadata: { name: u.name }, app_metadata: {} });
function newSession(u) {
  const ttl = mode.ttl.get(u.id) ?? 3600, exp = Math.floor(Date.now() / 1000) + ttl, id = ++n;
  const at = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: u.id, exp, n: id })}.c2ln`, rt = `r${id}`;
  access.set(at, { u, exp }); refresh.set(rt, u);
  return { access_token: at, refresh_token: rt, token_type: "bearer", expires_in: ttl, expires_at: exp, user: pub(u) };
}
const revoke = (u) => { for (const [k, v] of access) if (v.u === u) access.delete(k); for (const [k, v] of refresh) if (v === u) refresh.delete(k); };
const addUser = (name) => { const u = { id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, email: `${name}@essai.test`, name, pw: "motdepasse1" }; users.set(u.email, u); return u; };

const api = createServer(async (req, res) => {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors).end(); return; }
  let raw = ""; for await (const c of req) raw += c;
  const body = raw ? JSON.parse(raw) : {}, url = new URL(req.url, "http://x"), p = url.pathname;
  const send = (status, o) => { res.writeHead(status, { ...cors, "content-type": "application/json" }).end(o === null ? undefined : JSON.stringify(o)); };
  const fail = (s, code, msg = code) => send(s, { code, error_code: code, msg, message: msg });
  const a = access.get((req.headers.authorization ?? "").replace("Bearer ", "")), me = a && a.exp * 1000 > Date.now() ? a.u : null;
  const target = me ?? refresh.get(body.refresh_token) ?? users.get(body.email);
  if (target && mode.down.has(target.id)) return send(503, {});
  if (p === "/auth/v1/token") {
    const u = url.searchParams.get("grant_type") === "password" ? users.get(body.email) : refresh.get(body.refresh_token);
    if (url.searchParams.get("grant_type") === "password") return u?.pw === body.password ? send(200, newSession(u)) : fail(400, "invalid_credentials", "Invalid login credentials");
    return u ? send(200, newSession(u)) : fail(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
  }
  if (p === "/auth/v1/recover") { mails.push({ email: body.email, to: url.searchParams.get("redirect_to") }); return send(200, {}); }
  if (p === "/auth/v1/logout") { if (me) revoke(me); return send(204, null); }
  if (p === "/auth/v1/user") {
    if (!me) return fail(403, "session_not_found");
    if (req.method === "PUT") { if (body.password === me.pw) return fail(422, "same_password", "New password should be different from the old password."); me.pw = body.password; }
    return send(200, pub(me));
  }
  if (p === "/rest/v1/player_saves") {
    // comme les règles RLS : sans session, aucune ligne n'est visible
    const id = (url.searchParams.get("user_id") ?? "").replace("eq.", ""), row = me && (id === "" || id === me.id) ? saves.get(me.id) : undefined;
    const one = (req.headers.accept ?? "").includes("vnd.pgrst.object");
    if (req.method === "GET") return send(200, row ? (one ? row : [row]) : []);
    if (!me) return req.method === "POST" ? fail(401, "42501") : send(200, []);
    const iso = (t) => new Date(t).toISOString().replace("Z", "+00:00");
    if (req.method === "POST") {
      if (row) return fail(409, "23505");
      saves.set(me.id, { ...body, updated_at: iso(body.updated_at) });
    } else {
      if (!row || row.updated_at !== (url.searchParams.get("updated_at") ?? "").replace("eq.", "")) return send(200, []);
      saves.set(me.id, { ...body, updated_at: iso(body.updated_at) });
      if (mode.dropReply.delete(me.id)) { res.destroy(); return; } // enregistré, mais la réponse se perd
    }
    const now = { updated_at: saves.get(me.id).updated_at };
    return send(200, one ? now : [now]);
  }
  send(200, []);
});

// ───────── site compilé, relié au faux serveur ─────────
const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: `http://localhost:${API}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: "cle-de-test", NEXT_PUBLIC_HIDE_TEST_TOOLS: "", NEXT_PUBLIC_VAPID_PUBLIC_KEY: "", NEXT_TELEMETRY_DISABLED: "1" };
const next = ["node_modules/next/dist/bin/next"];
if (!process.argv.includes("--sans-compiler")) {
  const b = spawnSync(process.execPath, [...next, "build"], { env, stdio: "inherit" });
  if (b.status) process.exit(b.status);
}
await new Promise((r) => api.listen(API, r));
const web = spawn(process.execPath, [...next, "start", "-p", String(WEB)], { env, stdio: "ignore" });
for (let i = 0; i < 60; i++) { try { if ((await fetch(SITE)).ok) break; } catch { /* pas encore prêt */ } await sleep(250); }
const browser = await chromium.launch({ channel: "msedge" });
// garde-fou : rien ne reste ouvert si un essai se bloque
setTimeout(() => { console.log("ÉCHEC  temps dépassé (100 s)"); web.kill(); process.exit(1); }, 100_000).unref();

// ───────── outils ─────────
const until = async (what, fn, ms = 12000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return; if (Date.now() > end) throw new Error(`attendu : ${what}`); await sleep(100); } };
const same = (what, a, b) => { if (a !== b) throw new Error(`${what} : ${a} au lieu de ${b}`); };
const outside = new Set();
async function phone(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: "reduce", ...opts });
  await ctx.addInitScript(() => localStorage.setItem("gymdeck:news-seen", "2026-12-or-et-marbre"));
  const page = await ctx.newPage();
  page.on("request", (r) => { const h = new URL(r.url()).hostname; if (h && h !== "localhost") outside.add(h); });
  const go = async (path = "/") => { await page.goto(SITE + path); await page.locator(".boot").waitFor({ state: "detached" }); };
  const local = (k) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), k);
  const d = {
    ctx, page, go,
    gc: async () => (await local("gymdeck:proto:v1")).player.gc,
    sync: () => local("gymdeck:sync:v1"),
    async login(u, pw = u.pw) {
      const tab = page.locator(".seg button", { hasText: "Se connecter" });
      if (await tab.count()) await tab.click();
      await page.fill("#email", u.email); await page.fill("#pw", pw);
      await page.click(".authform button[type=submit]");
      await page.locator(".tabbar").waitFor();
    },
    async plus75() {
      const before = await d.gc();
      await page.click(".testfab"); await page.click("text=+75 GC");
      await until("+75 GC", async () => (await d.gc()) === before + 75, 3000);
    },
    async logout() { await page.click(".tab:has-text('Profil')"); await page.click("text=Se déconnecter"); await page.click("text=Oui, me déconnecter"); },
    offline: (v) => ctx.setOffline(v),
    see: (t, ms = 12000) => page.getByText(t).first().waitFor({ timeout: ms }),
    shot: (name) => page.waitForTimeout(500).then(() => page.screenshot({ path: `${OUT}/${name}.png` })),
  };
  return d;
}
const online = (u) => saves.get(u.id)?.state.gc;

// partie de départ : créée par le jeu lui-même, tutoriel passé
const seed = addUser("graine");
{ const d = await phone(); await d.go(); await d.login(seed).catch(async () => undefined); await until("première sauvegarde", () => saves.has(seed.id)); await d.ctx.close(); }
const base = saves.get(seed.id).state;
base.extra = { ...base.extra, tutorialDone: true };
const player = (name) => { const u = addUser(name); saves.set(u.id, { user_id: u.id, name, state: { ...structuredClone(base), name }, updated_at: new Date(Date.now() - 60000).toISOString().replace("Z", "+00:00") }); return u; };
/** Un autre appareil enregistre une partie avec 500 GC. */
const otherDevice = (u) => { const r = saves.get(u.id); saves.set(u.id, { ...r, state: { ...structuredClone(r.state), gc: 500 }, updated_at: new Date().toISOString().replace("Z", "+00:00") }); };

const recoveryUrl = (u) => { const s = newSession(u); return `/?motdepasse=1#access_token=${s.access_token}&expires_at=${s.expires_at}&expires_in=3600&refresh_token=${s.refresh_token}&token_type=bearer&type=recovery`; };

// ───────── parcours ─────────
const parcours = {
  "parcours complet : coupure, rechargement, GC, retour du réseau, déconnexion, reconnexion": async () => {
    const u = player("complet"), d = await phone();
    await d.go(); await d.login(u); await d.page.reload(); await d.page.locator(".tabbar").waitFor();
    await d.page.evaluate(() => navigator.serviceWorker.ready); await d.page.reload(); await d.page.locator(".tabbar").waitFor(); await sleep(1000);
    const start = await d.gc();
    await d.offline(true); await d.page.reload(); await d.page.locator(".tabbar").waitFor();
    await d.plus75(); await d.shot("hors-ligne"); await d.page.reload(); await d.page.locator(".tabbar").waitFor(); await sleep(1500);
    same("GC après rechargement hors ligne", await d.gc(), start + 75);
    await d.offline(false); await until("GC en ligne", () => online(u) === start + 75);
    await d.logout(); await d.page.locator("#email").waitFor();
    await d.login(u); same("GC après reconnexion", await d.gc(), start + 75);
  },
  "serveur en panne au démarrage : toujours connecté, envoi quand il revient": async () => {
    const u = player("panne"), d = await phone();
    await d.go(); await d.login(u); mode.down.add(u.id);
    await d.page.reload(); await d.page.locator(".tabbar").waitFor(); await d.plus75(); await sleep(3000);
    same("toujours connecté", await d.page.locator(".tabbar").count(), 1);
    const gc = await d.gc(); mode.down.delete(u.id);
    await until("GC en ligne", () => online(u) === gc, 25000);
  },
  "session expirée pendant la coupure : reconnexion sans perte": async () => {
    const u = player("expiree"), d = await phone();
    await d.go(); await d.login(u); await d.page.evaluate(() => navigator.serviceWorker.ready); await d.page.reload(); await d.page.locator(".tabbar").waitFor(); await sleep(1000);
    await d.offline(true); await d.plus75(); const gc = await d.gc(); revoke(u);
    await d.offline(false); await d.see(/Ta session a expiré/, 30000); await d.shot("session-expiree");
    same("e-mail déjà rempli", await d.page.inputValue("#email"), u.email);
    await d.page.reload(); await d.see(/Ta session a expiré/, 15000);
    await d.login(u); same("GC gardés", await d.gc(), gc); await until("GC en ligne", () => online(u) === gc);
  },
  "jeton périmé sans réseau : toujours connecté, renouvelé au retour": async () => {
    const u = player("jeton"), d = await phone(); mode.ttl.set(u.id, 5);
    await d.go(); await d.login(u); await d.offline(true); await d.plus75(); const gc = await d.gc();
    await sleep(6000); mode.ttl.delete(u.id); await d.offline(false);
    await until("GC en ligne", () => online(u) === gc, 45000); same("toujours connecté", await d.page.locator(".tabbar").count(), 1);
  },
  "joueur déjà touché par le bug : compte retrouvé avec sa progression": async () => {
    const u = player("touche"), d = await phone();
    await d.go(); await d.login(u); await sleep(1000);
    // état exact laissé par l'ancien bug : compte effacé, suivi resté, progression locale non notée
    await d.page.evaluate(() => { window.addEventListener("pagehide", () => {
      localStorage.removeItem("gymdeck:account:v1");
      const p = JSON.parse(localStorage.getItem("gymdeck:proto:v1")); p.player.gc = 333; localStorage.setItem("gymdeck:proto:v1", JSON.stringify(p));
      const s = JSON.parse(localStorage.getItem("gymdeck:sync:v1")); localStorage.setItem("gymdeck:sync:v1", JSON.stringify({ userId: s.userId, base: s.base, dirty: false, savedAt: s.savedAt }));
    }); });
    await d.page.reload(); await d.page.locator(".tabbar").waitFor();
    await until("333 GC en ligne", () => online(u) === 333); same("GC", await d.gc(), 333);
  },
  "deux parties différentes : le joueur choisit celle du téléphone": async () => {
    const u = player("choixtel"), d = await phone();
    await d.go(); await d.login(u); await sleep(1000); await d.offline(true); await d.plus75(); const gc = await d.gc(); otherDevice(u); await d.offline(false);
    await d.see("Quelle partie garder ?", 25000); same("rien d'écrasé en ligne", online(u), 500); same("rien d'écrasé ici", await d.gc(), gc); await d.shot("choix-partie");
    await d.page.getByText("Garder celle-ci").first().click(); await until("partie du téléphone en ligne", () => online(u) === gc);
  },
  "deux parties différentes : le joueur choisit celle en ligne": async () => {
    const u = player("choixligne"), d = await phone();
    await d.go(); await d.login(u); await sleep(1000); await d.offline(true); await d.plus75(); otherDevice(u); await d.offline(false);
    await d.see("Quelle partie garder ?", 25000); await d.page.getByText("Garder celle-ci").last().click();
    await until("500 GC", async () => (await d.gc()) === 500); same("en ligne", online(u), 500);
  },
  "réponse perdue au milieu d'un envoi : pas de fausse alerte": async () => {
    const u = player("reponse"), d = await phone();
    await d.go(); await d.login(u); await sleep(1000); mode.dropReply.add(u.id); await d.plus75(); await sleep(3000); await d.plus75(); const gc = await d.gc();
    await until("GC en ligne", () => online(u) === gc, 30000); same("aucune question", await d.page.getByText("Quelle partie garder ?").count(), 0);
  },
  "déconnexion sans réseau : prévenu, partie gardée, retrouvée ensuite": async () => {
    const u = player("deco"), other = player("frere"), d = await phone();
    await d.go(); await d.login(u); await sleep(1000); await d.offline(true); await d.plus75(); const gc = await d.gc();
    await d.logout(); await d.see("Partie pas encore envoyée"); await d.shot("deconnexion-hors-ligne");
    await d.page.click("text=Rester connecté"); same("GC gardés", await d.gc(), gc);
    await d.page.click("text=Se déconnecter"); await d.page.click("text=Oui, me déconnecter"); await d.page.click("text=Me déconnecter quand même");
    await d.page.locator("#email").waitFor(); await d.offline(false);
    await d.login(other); same("l'autre compte a sa propre partie", await d.gc(), base.gc); await d.logout(); await d.page.locator("#email").waitFor();
    await d.login(u); same("GC retrouvés", await d.gc(), gc); await until("GC en ligne", () => online(u) === gc);
  },
  "mot de passe oublié : e-mail, nouvel écran, partie retrouvée": async () => {
    const u = player("oubli"), d = await phone();
    await d.go(); await d.page.locator(".seg button", { hasText: "Se connecter" }).click(); await d.page.fill("#email", u.email); await d.page.click("text=Mot de passe oublié ?");
    await d.see(/E-mail envoyé/); same("adresse de retour", mails.find((m) => m.email === u.email).to, `${SITE}/?motdepasse=1`);
    await d.go("/confidentialite").catch(() => undefined); await d.page.goto(SITE + recoveryUrl(u)); await d.page.locator("#npw").waitFor(); await d.shot("nouveau-mot-de-passe");
    await d.page.fill("#npw", "court"); await d.page.fill("#npw2", "court"); await d.page.click("text=Enregistrer"); await d.see(/8 caractères minimum\./);
    await d.page.fill("#npw", "nouveau-mdp"); await d.page.fill("#npw2", "nouveau-mdq"); await d.page.click("text=Enregistrer"); await d.see(/pas identiques/);
    await d.page.reload(); await d.page.locator("#npw").waitFor();
    await d.page.fill("#npw", "nouveau-mdp"); await d.page.fill("#npw2", "nouveau-mdp"); await d.page.click("text=Enregistrer");
    await d.see("Mot de passe changé"); await d.shot("mot-de-passe-change"); await d.page.click("text=Retrouver ma partie"); await d.page.locator(".tabbar").waitFor();
    same("partie retrouvée", await d.gc(), base.gc); same("adresse nettoyée", d.page.url(), `${SITE}/`);
    await d.logout(); await d.page.locator("#email").waitFor(); await d.login(u, "nouveau-mdp");
  },
  "mot de passe oublié avec une partie non envoyée sur ce téléphone": async () => {
    const u = player("oubli2"), d = await phone();
    await d.go(); await d.login(u); await sleep(1000); mode.down.add(u.id); await d.plus75(); const gc = await d.gc(); await sleep(2500); mode.down.delete(u.id);
    await d.page.goto("about:blank"); await d.page.goto(SITE + recoveryUrl(u)); await d.page.fill("#npw", "nouveau-mdp"); await d.page.fill("#npw2", "nouveau-mdp"); await d.page.click("text=Enregistrer");
    await d.page.click("text=Retrouver ma partie"); await d.page.locator(".tabbar").waitFor(); same("GC", await d.gc(), gc); await until("GC en ligne", () => online(u) === gc);
  },
  "lien expiré : message clair et nouvel e-mail": async () => {
    const d = await phone();
    await d.go("/?motdepasse=1#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
    await d.see("Lien expiré"); await d.page.fill("#remail", "perdu@essai.test"); await d.page.click("text=Recevoir un nouvel e-mail"); await d.see(/E-mail envoyé/); await d.shot("lien-expire");
    same("e-mail demandé", mails.some((m) => m.email === "perdu@essai.test"), true);
    await d.page.click("text=Retour à GymDeck"); await d.page.locator("#email").waitFor();
  },
  "module de connexion impossible à télécharger : nouvel essai au retour du réseau": async () => {
    const u = player("module"), d = await phone({ serviceWorkers: "block" }); let block = false, hits = 0;
    await d.ctx.route("**/_next/static/chunks/*.js", async (r) => { const res = await r.fetch(); const t = await res.text(); if (block && t.includes("GoTrueClient")) { hits++; return r.abort(); } return r.fulfill({ response: res, body: t }); });
    await d.go(); await d.login(u); await sleep(1000); block = true; await d.page.reload(); await d.page.locator(".tabbar").waitFor(); await d.plus75(); const gc = await d.gc(); await sleep(2500);
    if (!hits) throw new Error("le module n'a pas été bloqué, essai non valable");
    block = false; await until("GC en ligne", () => online(u) === gc, 30000);
  },
  "textes honnêtes : joueurs, attaques, classement et défi annoncés comme simulés": async () => {
    const d = await phone(); await d.go("/demo"); await d.page.click(".tab:has-text('Combats')");
    await d.see("Prototype : les adversaires sont des joueurs simulés."); await d.see("Prototype : ces attaques sont simulées."); await d.see(/les autres joueurs du classement sont simulés/); await d.shot("combats");
    await d.page.evaluate(() => { window.location.hash = "saison"; }); await d.page.getByRole("tab", { name: "Missions" }).click();
    await d.see("Défi de la semaine · communauté simulée"); await d.see(/le compteur est simulé/); await d.shot("defi");
  },
  "deux onglets en démo : l'onglet inactif n'efface pas ce qui est joué dans l'autre": async () => {
    const d = await phone(); await d.go("/demo"); const b = await d.ctx.newPage(); await b.goto(`${SITE}/demo`); await b.locator(".tabbar").waitFor(); await sleep(1000);
    const game = () => d.page.evaluate(() => JSON.parse(localStorage.getItem("gymdeck:demo:v1")).player), before = await game();
    await d.page.bringToFront(); await d.page.click(".tab:has-text('Boutique')"); await d.page.getByRole("button", { name: /75/ }).first().click(); await d.page.getByRole("dialog").locator(".btn.primary").click();
    await until("achat enregistré", async () => (await game()).boosters.length === before.boosters.length + 1); const bought = await game();
    await b.bringToFront(); await sleep(21000); const after = await game(); // le Marché de l'onglet B avance tout seul toutes les 20 s
    same("booster gardé", after.boosters.length, bought.boosters.length); if (after.gc < bought.gc || after.gc >= before.gc) throw new Error(`GC : ${before.gc} → ${bought.gc} → ${after.gc}`);
    await b.click(".tab:has-text('Boutique')"); await until("solde à jour dans l'onglet B", async () => (await b.locator(".screen .topbar").innerText()).replace(/\D/g, "") === String((await game()).gc));
  },
  "deux onglets avec un compte : tout s'additionne, aucune question, déconnexion commune": async () => {
    const u = player("onglets"), d = await phone(); await d.go(); await d.login(u); await sleep(1000);
    const b = await d.ctx.newPage(); await b.goto(SITE); await b.locator(".tabbar").waitFor(); await sleep(1500); const start = await d.gc();
    const plus = async (p) => { await p.bringToFront(); const g = await d.gc(); await p.click(".testfab"); await p.click("text=+75 GC"); await until("+75 GC", async () => (await d.gc()) === g + 75, 3000); await p.keyboard.press("Escape"); };
    await plus(d.page); await d.page.reload(); await d.page.locator(".tabbar").waitFor(); await plus(d.page);
    await b.click(".testfab"); await b.click("text=+75 GC"); await until("les 3 gains additionnés", async () => (await d.gc()) === start + 225, 3000);
    await until("GC en ligne", () => online(u) === start + 225); await sleep(21000);
    same("GC ensuite", await d.gc(), start + 225); same("GC en ligne ensuite", online(u), start + 225);
    for (const p of [d.page, b]) same("aucune question", await p.getByText("Quelle partie garder ?").count(), 0);
    for (const p of [b, d.page]) { await p.bringToFront(); await p.keyboard.press("Escape"); await sleep(500); } await d.logout(); await d.page.locator("#email").waitFor(); await b.locator("#email").waitFor(); await sleep(2500); same("partie en ligne intacte", online(u), start + 225);
    await d.login(u); await b.locator(".tabbar").waitFor(); same("GC après reconnexion", await d.gc(), start + 225);
  },
  "deux onglets et un autre appareil : une seule réponse suffit": async () => {
    const u = player("onglets2"), d = await phone(); await d.go(); await d.login(u); await sleep(1000);
    const b = await d.ctx.newPage(); await b.goto(SITE); await b.locator(".tabbar").waitFor(); await sleep(1500);
    await d.offline(true); await d.plus75(); const gc = await d.gc(); otherDevice(u); await d.offline(false);
    for (const p of [d.page, b]) await p.getByText("Quelle partie garder ?").first().waitFor({ timeout: 30000 });
    await d.page.getByText("Garder celle-ci").first().click(); await until("partie du téléphone en ligne", () => online(u) === gc);
    await b.getByText("Quelle partie garder ?").first().waitFor({ state: "detached" }); same("GC", await d.gc(), gc);
  },
  "nettoyage des doublons : les UR et LR restent, dans la Collection comme dans la Forge": async () => {
    for (const where of ["collection", "forge"]) {
      const d = await phone(); await d.go("/demo"); const p = d.page;
      await p.evaluate(() => {
        const k = "gymdeck:demo:v1", s = JSON.parse(localStorage.getItem(k)), slug = s.player.cards[0]?.exerciseSlug ?? "squat";
        s.player.cards.push(...["C", "UR", "LR"].flatMap((rarity) => [1, 2, 3].map((i) => ({ id: "essai-" + rarity + i, obtainedSeq: 900 + i, exerciseSlug: slug, rarity, atq: 100 * i, def: 100 * i, passive: null }))));
        localStorage.setItem(k, JSON.stringify(s));
      });
      await d.go("/demo"); const count = () => p.evaluate(() => { const c = JSON.parse(localStorage.getItem("gymdeck:demo:v1")).player.cards; return ["C", "UR", "LR"].map((r) => c.filter((x) => x.id.startsWith("essai-" + r)).length).join(); });
      same("cartes de départ", await count(), "3,3,3");
      await p.click(".tab:has-text('Collection')");
      if (where === "forge") { await p.click(".forgebtn"); await p.getByRole("button", { name: /^Recycler mes/ }).click(); } else await p.getByRole("button", { name: /^Nettoyer les doublons/ }).click();
      const box = p.getByRole("dialog"); await box.getByText(/Tes UR, tes LR/).waitFor(); await d.shot("doublons-" + where);
      await box.locator(".btn.primary").click(); await until("doublons partis", async () => (await count()).startsWith("1,") || (await count()).startsWith("0,"));
      same("UR et LR gardées (" + where + ")", (await count()).slice(2), "3,3");
    }
  },
  "mise au Marché : effacer puis taper 50 donne 50, jamais sous le minimum": async () => {
    const d = await phone(); await d.go("/demo"); const p = d.page;
    await p.click(".tab:has-text('Boutique')"); await p.getByRole("button", { name: /Marché/ }).or(p.getByRole("tab", { name: /Marché/ })).first().click();
    await p.locator("button.acell").first().click(); const box = p.getByLabel("Ta mise en GC"), ok = p.getByRole("dialog").locator(".btn.primary"); await box.waitFor();
    const min = Number((await p.getByText(/^Minimum \d+ GC/).innerText()).match(/\d+/)[0]);
    same("mise proposée", await box.inputValue(), String(min));
    await box.fill(""); same("champ vide", await box.inputValue(), ""); same("bouton bloqué", await ok.isDisabled(), true); same("texte", await ok.innerText().then((t) => t.toLowerCase()), `mise minimum : ${min} gc`); await d.shot("mise-vide");
    const want = String(min + 39); await box.pressSequentially(want); same("champ", await box.inputValue(), want); await d.shot("mise-tapee");
    await p.getByLabel("Moins", { exact: true }).click(); if (Number(await box.inputValue()) >= Number(want)) throw new Error("« Moins » ne baisse pas la mise");
    await box.fill(""); await p.getByLabel("Plus", { exact: true }).click(); same("« Plus » depuis un champ vide", await box.inputValue(), String(min));
    const gc = () => p.evaluate(() => JSON.parse(localStorage.getItem("gymdeck:demo:v1")).player.gc), before = await gc();
    await ok.click(); await until("mise bloquée", async () => (await gc()) === before - min, 4000);
  },
  "notifications cachées, rappel de séance gardé": async () => {
    const u = player("notif"), d = await phone(); await d.go(); await d.login(u); await d.page.click(".tab:has-text('Profil')");
    await d.see("Rappel de séance"); same("entrée Notifications", await d.page.locator(".linkrow", { hasText: "Notifications" }).count(), 0);
  },
};

let bad = 0;
const only = process.env.SEUL;
const jobs = Object.entries(parcours).filter(([k]) => !only || only.split("|").some((x) => k.includes(x)));
// quelques parcours à la fois, pour rester rapide sans surcharger l'ordinateur
await Promise.all([0, 1, 2, 3].map(async () => {
  for (let j; (j = jobs.shift());) {
    try { await j[1](); console.log(`OK     ${j[0]}`); } catch (e) { bad++; console.log(`ÉCHEC  ${j[0]}\n       ${String(e.message).split("\n").slice(0, 4).join("\n       ")}`); }
  }
}));
if (outside.size) { bad++; console.log(`ÉCHEC  adresses extérieures contactées : ${[...outside].join(", ")}`); }
await browser.close(); web.kill(); api.close(); api.closeAllConnections();
console.log(bad ? `${bad} échec(s)` : "Tous les parcours sont bons");
process.exit(bad ? 1 : 0);
