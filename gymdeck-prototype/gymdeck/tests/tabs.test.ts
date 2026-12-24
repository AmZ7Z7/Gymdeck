import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sharedCell } from "../src/lib/tabs";

/** Stockage du navigateur, commun à tous les onglets. */
const store = new Map<string, string>();
let full = false;
beforeEach(() => {
  store.clear(); full = false;
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { if (full) throw new Error("plein"); store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
});
afterEach(() => vi.unstubAllGlobals());

interface Game { gc: number; boosters: number }
const tab = (start: Game, onForeign = vi.fn()) => {
  const c = sharedCell<Game>({ key: () => "partie", initial: start, onForeign });
  c.start(start); c.current = start;
  return { c, onForeign };
};

describe("plusieurs onglets ouverts", () => {
  it("un onglet inactif reprend ce qui a été joué dans l'autre au lieu de l'écraser", () => {
    const a = tab({ gc: 100, boosters: 0 }), b = tab({ gc: 100, boosters: 0 });
    a.c.current = { gc: 25, boosters: 1 }; // achat dans l'onglet A
    b.c.current = { ...b.c.current, gc: b.c.current.gc + 5 }; // puis une action dans l'onglet B
    expect(a.c.current).toEqual({ gc: 30, boosters: 1 });
    expect(b.onForeign).toHaveBeenCalledTimes(1);
  });

  it("ses propres enregistrements ne passent pas pour ceux d'un autre onglet", () => {
    const a = tab({ gc: 1, boosters: 0 });
    const mine = { gc: 2, boosters: 0 };
    a.c.current = mine;
    expect(a.c.current).toBe(mine);
    expect(a.onForeign).not.toHaveBeenCalled();
  });

  it("stockage plein : la version en mémoire reste la bonne, pas de retour en arrière", () => {
    const a = tab({ gc: 1, boosters: 0 });
    full = true;
    a.c.current = { gc: 2, boosters: 0 };
    expect(a.c.current.gc).toBe(2);
  });

  it("entrée effacée ou illisible : on garde notre partie", () => {
    const a = tab({ gc: 7, boosters: 0 });
    store.set("partie", "{cassé"); expect(a.c.current.gc).toBe(7);
    store.delete("partie"); expect(a.c.current.gc).toBe(7);
    expect(a.onForeign).not.toHaveBeenCalled();
  });

  it("suivi en ligne effacé par une déconnexion ailleurs : effacé ici aussi", () => {
    store.set("suivi", '{"userId":"u"}');
    const onForeign = vi.fn();
    const c = sharedCell<{ userId: string } | null>({ key: () => "suivi", initial: null, whenRemoved: null, onForeign });
    c.start({ userId: "u" });
    store.delete("suivi");
    expect(c.current).toBeNull();
    expect(onForeign).toHaveBeenCalledWith(null, { userId: "u" });
  });
});
