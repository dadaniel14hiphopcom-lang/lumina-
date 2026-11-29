/* Lumina — Service Worker de Notificações Web Push (Firebase Cloud Messaging) */
/* eslint-disable no-undef */

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    try {
      const text = event.data.text();
      payload = { notification: { title: 'Lumina', body: text } };
    } catch {
      payload = {};
    }
  }

  const data = payload && typeof payload.data === 'object' && payload.data ? payload.data : {};
  const notif =
    payload && typeof payload.notification === 'object' && payload.notification
      ? payload.notification
      : {};

  const title = String(data.title || notif.title || 'Lumina').slice(0, 120);
  const body = String(data.body || notif.body || 'Você recebeu uma nova atualização.').slice(0, 240);
  const icon = String(data.icon || notif.icon || '/pwa-192x192.png');
  const badge = String(data.badge || '/pwa-192x192.png');
  const tag = String(data.tag || data.type || payload.fcmMessageId || `lumina-${Date.now()}`);
  const targetUrl = String(
    data.url ||
      (payload.fcmOptions && payload.fcmOptions.link) ||
      notif.click_action ||
      '/?nav=notifications'
  );

  const options = {
    body,
    icon,
    badge,
    tag,
    renotify: true,
    data: {
      url: targetUrl,
      type: data.type || '',
      postId: data.postId || '',
      actorUsername: data.actorUsername || '',
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl =
    (event.notification.data && event.notification.data.url) || '/?nav=notifications';

  let resolvedUrl = '/';
  try {
    const parsed = new URL(rawUrl, self.location.origin);
    resolvedUrl =
      parsed.origin === self.location.origin
        ? `${parsed.pathname}${parsed.search}${parsed.hash}`
        : '/';
  } catch {
    resolvedUrl = '/?nav=notifications';
  }

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if ('focus' in client) {
            client.postMessage({
              type: 'LUMINA_OPEN_URL',
              url: resolvedUrl,
              data: event.notification.data || {},
            });
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(resolvedUrl);
        }
        return undefined;
      })
  );
});
