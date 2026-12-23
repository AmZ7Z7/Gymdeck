import { beforeEach, describe, expect, it, vi } from "vitest";

/** Vrai client Supabase, faux serveur (aucun appel réseau) : que répond GymDeck selon l'état du serveur ? */
type Reply = { status: number; body: unknown } | "offline";
const USER = { id: "u1", email: "test@exemple.fr", aud: "authenticated", user_metadata: { name: "Testeur" } };
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const token = (exp: number) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: "u1", exp })}.c2ln`;
const err = (status: number, code: string, msg = code): Reply => ({ status, body: { code, error_code: code, msg, message: msg } });

let store: Map<string, string>;
let routes: Record<string, Reply>;
let calls: string[];

function session(expired: boolean) {
  const exp = Math.floor(Date.now() / 1000) + (expired ? -3600 : 3600);
  store.set("sb-faux-auth-token", JSON.stringify({ access_token: token(exp), refresh_token: "r1", expires_at: exp, expires_in: 3600, token_type: "bearer", user: USER }));
}

async function cloud() {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://faux.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "cle-de-test");
  return import("../src/lib/cloud");
}

beforeEach(() => {
  store = new Map(); routes = {}; calls = [];
  const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal("window", { localStorage, location: { href: "https://gymdeck.test/", origin: "https://gymdeck.test", hash: "" }, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal("document", { visibilityState: "visible" });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    const key = `${init?.method ?? "GET"} ${u.pathname}`;
    calls.push(`${key}${u.search}`);
    const r = routes[key] ?? "offline";
    if (r === "offline") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
  });
});

describe("session : déconnecter seulement si le serveur le confirme", () => {
  it("serveur joignable : session reconnue", async () => {
    session(false);
    routes["GET /auth/v1/user"] = { status: 200, body: USER };
    expect(await (await cloud()).cloudSession()).toEqual({ status: "ok", user: { id: "u1", email: "test@exemple.fr", name: "Testeur" } });
  });

  it("pas de réseau : on reste connecté, et la session reste sur le téléphone", async () => {
    session(false);
    expect(await (await cloud()).cloudSession()).toEqual({ status: "unreachable" });
    expect(store.has("sb-faux-auth-token")).toBe(true);
  });

  it("serveur en panne : on reste connecté", async () => {
    session(false);
    for (const status of [500, 503]) {
      routes["GET /auth/v1/user"] = { status, body: {} };
      expect(await (await cloud()).cloudSession()).toEqual({ status: "unreachable" });
    }
  });

  it("session refusée par le serveur : terminée", async () => {
    session(false);
    routes["GET /auth/v1/user"] = err(403, "session_not_found");
    expect(await (await cloud()).cloudSession()).toEqual({ status: "ended" });
  });

  it("aucune session sur le téléphone : terminée", async () => {
    expect(await (await cloud()).cloudSession()).toEqual({ status: "ended" });
  });

  it("jeton expiré pendant la coupure, puis renouvellement refusé", async () => {
    session(true);
    routes["POST /auth/v1/token"] = err(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
    expect(await (await cloud()).cloudSession()).toEqual({ status: "ended" });
  });
});

describe("sauvegarde : un serveur muet n'est jamais pris pour un compte vide", () => {
  it("panne : « injoignable », pas « aucune sauvegarde »", async () => {
    session(false);
    routes["GET /rest/v1/player_saves"] = err(400, "PGRST000");
    const c = await cloud();
    expect(await c.cloudLoad("u1")).toBeUndefined();
    expect(await c.cloudStamp("u1")).toBeUndefined();
  });

  it("compte vraiment vide : null", async () => {
    session(false);
    routes["GET /rest/v1/player_saves"] = { status: 200, body: [] };
    const c = await cloud();
    expect(await c.cloudLoad("u1")).toBeNull();
    expect(await c.cloudStamp("u1")).toBeNull();
  });

  it("sans session valable, ou avec celle d'un autre compte : aucune demande n'est envoyée", async () => {
    let c = await cloud();
    expect(await c.cloudLoad("u1")).toBeUndefined();
    session(false);
    c = await cloud();
    expect(await c.cloudSave("autre", {} as never, null, new Date().toISOString())).toEqual({ ok: false, conflict: false });
    expect(calls.filter((x) => x.includes("/rest/"))).toEqual([]);
  });
});

describe("mot de passe oublié", () => {
  it("l'e-mail ramène sur l'écran « Nouveau mot de passe »", async () => {
    routes["POST /auth/v1/recover"] = { status: 200, body: {} };
    expect(await (await cloud()).cloudResetPassword("test@exemple.fr")).toBeNull();
    expect(decodeURIComponent(calls[0]!)).toContain("redirect_to=https://gymdeck.test/?motdepasse=1");
  });

  it("changement réussi, refusé, ou lien plus valable", async () => {
    session(false);
    const c = await cloud();
    routes["PUT /auth/v1/user"] = { status: 200, body: USER };
    expect(await c.cloudUpdatePassword("nouveau-mdp")).toBeNull();
    routes["PUT /auth/v1/user"] = err(422, "same_password", "New password should be different from the old password.");
    expect(await c.cloudUpdatePassword("nouveau-mdp")).toMatch(/différent de l’ancien/);
    routes["PUT /auth/v1/user"] = "offline";
    expect(await c.cloudUpdatePassword("nouveau-mdp")).toBe(c.OFFLINE_MSG);
    store.clear();
    expect(await c.cloudUpdatePassword("nouveau-mdp")).toBe("ended");
  });
});
