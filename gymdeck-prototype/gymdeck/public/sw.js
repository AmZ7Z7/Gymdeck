/* GymDeck : script de fond du téléphone.
   1) Hors connexion : les pages et images déjà vues sont gardées, GymDeck s'ouvre même sans réseau.
   2) Notifications. */

const CACHE = "gymdeck-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  // anciennes versions du cache : supprimées
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

const put = async (req, res) => {
  if (!res || !res.ok || res.type === "opaque") return;
  try { await (await caches.open(CACHE)).put(req, res); } catch { /* stockage plein : tant pis */ }
};

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // seulement GymDeck (pas Supabase, pas les statistiques)
  if (url.origin !== self.location.origin || url.pathname.startsWith("/_vercel")) return;

  // fichiers du site à nom unique (jamais modifiés) : le cache d'abord
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { event.waitUntil(put(req, res.clone())); return res; })));
    return;
  }
  // pages : le réseau d'abord (toujours la dernière version), la copie gardée si le réseau manque
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).then((res) => { event.waitUntil(put(req, res.clone())); return res; })
      .catch(async () => (await caches.match(req, { ignoreSearch: true })) || (await caches.match("/")) || Response.error()));
    return;
  }
  // images, sons, icônes : la copie gardée tout de suite, mise à jour en arrière-plan
  if (url.pathname.startsWith("/assets/") || /\.(png|webp|jpg|svg|mp4|webm|woff2?)$/.test(url.pathname)) {
    event.respondWith(caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => { event.waitUntil(put(req, res.clone())); return res; });
      if (hit) { event.waitUntil(net.catch(() => undefined)); return hit; }
      return net;
    }));
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data ? event.data.text() : "" }; }
  event.waitUntil(self.registration.showNotification(data.title || "GymDeck", {
    body: data.body || "",
    icon: "/icon-192.png?v=2",
    badge: "/icon-192.png?v=2",
    tag: data.tag,
    data: { url: data.url || "/" },
  }));
});

// Toucher la notification : ouvre GymDeck (ou le remet au premier plan) sur la bonne page.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) {
        await w.focus();
        if ("navigate" in w) await w.navigate(url);
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
