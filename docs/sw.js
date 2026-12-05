// Shows the reminder when a push arrives, and opens the app when it is tapped.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
// Pages always come from the network, never from a saved copy, so an update shows the next time the app is opened.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: "no-store" }).catch(() => fetch(e.request)));
});
// What is ticked today, as the page last saved it (a worker can't read the page's own storage, so the page copies it here).
const saved = (key) => new Promise((res) => {
  const r = indexedDB.open("post-reminder", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onerror = () => res(undefined);
  r.onsuccess = () => { try { const q = r.result.transaction("kv").objectStore("kv").get(key); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); } catch { res(undefined); } };
});
self.addEventListener("push", (e) => {
  let d = {};
  try { d = (e.data ? e.data.json() : {}) || {}; } catch { try { d = { body: e.data ? e.data.text() : "" }; } catch { d = {}; } }
  // Every push must end in a notification (an iPhone drops the subscription of an app that stays silent), so the plain
  // one is the fallback for anything that goes wrong below.
  const show = (title, body) => self.registration.showNotification(String(title || "Time to post"), { body: String(body || ""), icon: "icon-192.png", badge: "icon-192.png", tag: d.tag || "post", renotify: true, data: { url: "./" } });
  if (d.kind !== "check") return e.waitUntil(show(d.title, d.body));
  // the follow-up: heavy when something for that round is still unticked, a short "done" when nothing is
  e.waitUntil((async () => {
    try {
      const apps = Array.isArray(d.apps) ? d.apps : [];
      const done = (await saved("posted-" + new Date().toLocaleDateString("en-CA"))) || {};
      const missing = apps.filter((a) => !done[d.hour + "|" + a]);
      if (!apps.length) await show(d.title, d.body);
      else if (!missing.length) await show(`${d.which} done`, `All ${apps.length} posted. Nice.`);
      else await show(`STILL NOT POSTED: ${String(d.which).toLowerCase()}`, `${d.minutes} minutes gone and ${missing.length === apps.length ? "nothing is" : `${missing.length} still ${missing.length === 1 ? "isn't" : "aren't"}`} ticked. ${missing.join(" · ")}. Post now.`);
    } catch { return show(d.title, d.body); }
    // the follow-up takes the place of that round's first reminder in the list
    try { if (d.replaces) for (const n of await self.registration.getNotifications({ tag: d.replaces })) n.close(); } catch { /* not every phone can */ }
  })());
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) if ("focus" in c) return c.focus();
    return self.clients.openWindow(new URL("./", self.registration.scope).href);
  }));
});
