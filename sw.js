"use strict";

self.addEventListener("install", event => {
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", event => {
  let payload = {};
  if (event.data) {
    try { payload = event.data.json(); }
    catch { payload = { body: event.data.text() }; }
  }

  const title = payload.title || "Man Mohan Dairy";
  const options = {
    body: payload.body || "You have a new order update.",
    icon: "/man-mohan-dairy/assets/icon-192.png",
    badge: "/man-mohan-dairy/assets/icon-192.png",
    tag: payload.tag || "mmd-order-update",
    data: {
      url: payload.url || "/man-mohan-dairy/dashboard.html",
      order_id: payload.order_id || null
    }
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(
    event.notification.data?.url || "/man-mohan-dairy/dashboard.html",
    self.location.origin
  ).href;

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true
    });
    for (const client of windows) {
      if (client.url.startsWith(self.location.origin + "/man-mohan-dairy/") && "focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(target);
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
