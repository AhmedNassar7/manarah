// Loaded into the generated service worker (see workbox.importScripts in vite.config.ts).
// The names here — "snooze", "manarah:snooze", "?snooze=", "manarah:open" — are shared with src/notifications.ts.

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(handleClick(event.action, event.notification.data || {}));
});

async function handleClick(action, { key, route }) {
  const scope = self.registration.scope;
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  // Other sites can share this origin (github.io project pages), so only our own scope counts.
  const app = windows.find((client) => client.url.startsWith(scope));

  if (action === "snooze" && key) {
    // The open tab does the reminding, so it keeps the snooze. With no tab open nothing could remind — open one.
    if (app) app.postMessage({ type: "manarah:snooze", key });
    else await self.clients.openWindow(`${scope}?snooze=${encodeURIComponent(key)}`);
    return;
  }

  if (app) {
    if (route) app.postMessage({ type: "manarah:open", route });
    await app.focus();
  } else {
    await self.clients.openWindow(scope + (route || ""));
  }
}
