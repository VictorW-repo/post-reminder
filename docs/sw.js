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
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : "" }; }
  const show = (title, body) => self.registration.showNotification(title, { body, icon: "icon-192.png", badge: "icon-192.png", tag: d.tag || "post", renotify: true, data: { url: "./" } });
  if (d.kind !== "check") return e.waitUntil(show(d.title || "Time to post", d.body || ""));
  // the follow-up: heavy when something for that round is still unticked, a short "done" when nothing is
  e.waitUntil((async () => {
    const done = (await saved("posted-" + new Date().toLocaleDateString("en-CA"))) || {};
    const missing = (d.apps || []).filter((a) => !done[d.hour + "|" + a]);
    if (!missing.length) return show(`${d.which} done`, `All ${d.apps.length} posted. Nice.`);
    const all = missing.length === d.apps.length;
    return show(`STILL NOT POSTED: ${String(d.which).toLowerCase()}`, `${d.minutes} minutes gone and ${all ? "nothing is" : `${missing.length} still aren't`} ticked. ${missing.join(" · ")}. Post now.`);
  })());
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) if ("focus" in c) return c.focus();
    return self.clients.openWindow(new URL("./", self.registration.scope).href);
  }));
});
