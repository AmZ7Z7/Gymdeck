/**
 * GymDeck ouvert dans plusieurs onglets : une seule partie, partagée par tous.
 * Chaque onglet garde une copie en mémoire. Avant de la lire, on regarde si un autre onglet a enregistré depuis :
 * si oui, on reprend sa version. Aucune action ne part donc d'une copie ancienne, et rien n'est écrasé.
 */

export interface SharedCell<T> {
  /** Dernière version connue, celle d'un autre onglet comprise. L'affecter l'enregistre sur l'appareil. */
  current: T;
  /** À appeler une fois au démarrage : `value` devient la version de cet onglet, sans l'enregistrer. */
  start: (value: T) => void;
}

interface Options<T> {
  /** Lu à chaque fois : la démo change de clé au démarrage. */
  key: () => string;
  initial: T;
  /** Valeur à prendre quand un autre onglet a effacé l'entrée. Sans ce réglage, on garde la nôtre. */
  whenRemoved?: T;
  /** Un autre onglet a enregistré une nouvelle version. */
  onForeign: (next: T, previous: T) => void;
}

const read = (key: string): string | null | undefined => {
  try { return localStorage.getItem(key); } catch { return undefined; } // undefined : stockage indisponible
};

export function sharedCell<T>(o: Options<T>): SharedCell<T> {
  let value = o.initial;
  let started = false;
  /** Texte vu en dernier dans le stockage : s'il a changé, c'est un autre onglet qui l'a écrit. */
  let seen: string | null | undefined;

  const refresh = () => {
    if (!started) return;
    const raw = read(o.key());
    if (raw === undefined || raw === seen) return;
    seen = raw;
    let next: T;
    if (raw === null) {
      if (!("whenRemoved" in o)) return;
      next = o.whenRemoved as T;
    } else try { next = JSON.parse(raw) as T; } catch { return; }
    const previous = value;
    value = next;
    o.onForeign(next, previous);
  };

  return {
    get current() { refresh(); return value; },
    set current(next: T) {
      value = next;
      try {
        const raw = next === null ? null : JSON.stringify(next);
        if (raw === null) localStorage.removeItem(o.key()); else localStorage.setItem(o.key(), raw);
        seen = raw;
      } catch { /* stockage indisponible ou plein : `seen` ne bouge pas, notre version en mémoire reste la bonne */ }
    },
    start(next: T) { value = next; seen = read(o.key()); started = true; },
  };
}
