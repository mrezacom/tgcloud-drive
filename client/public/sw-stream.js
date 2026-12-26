/* TGCloud Drive Service Worker — HTTP Range Streaming & Zero-RAM Large Downloads */
'use strict';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

async function resolveTargetClient(clientId) {
  if (clientId) {
    const direct = await self.clients.get(clientId);
    if (direct) return direct;
  }
  const allClients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });
  if (allClients.length === 0) return null;
  const focused = allClients.find((c) => c.focused || c.visibilityState === 'visible');
  return focused || allClients[0];
}

function openStreamViaBridge(client, payload) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const port = channel.port1;
    let settled = false;

    const timeoutId = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          port.close();
        } catch (_) {}
        reject(new Error('Timed out waiting for TGCloud stream bridge metadata.'));
      }
    }, 20000);

    port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || msg.type !== 'META') return;
      if (!settled) {
        settled = true;
        clearTimeout(timeoutId);
        resolve({ meta: msg, port });
      }
    };

    try {
      client.postMessage(payload, [channel.port2]);
    } catch (err) {
      clearTimeout(timeoutId);
      reject(err);
    }
  });
}

function createPullStream(port) {
  let closed = false;

  const safePost = (msg) => {
    if (closed) return;
    try {
      port.postMessage(msg);
    } catch (_) {}
  };

  return new ReadableStream({
    pull(controller) {
      if (closed) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const onMessage = (event) => {
          const msg = event.data;
          if (!msg) return;
          if (msg.type === 'CHUNK') {
            port.onmessage = null;
            const bytes = new Uint8Array(msg.buffer);
            if (bytes.byteLength > 0) {
              controller.enqueue(bytes);
            }
            resolve();
          } else if (msg.type === 'END') {
            port.onmessage = null;
            closed = true;
            try {
              port.close();
            } catch (_) {}
            controller.close();
            resolve();
          } else if (msg.type === 'ERROR') {
            port.onmessage = null;
            closed = true;
            try {
              port.close();
            } catch (_) {}
            const err = new Error(msg.message || 'Stream error');
            controller.error(err);
            reject(err);
          }
        };

        port.onmessage = onMessage;
        safePost({ type: 'PULL' });
      });
    },
    cancel() {
      if (closed) return;
      closed = true;
      port.onmessage = null;
      safePost({ type: 'CANCEL' });
      try {
        port.close();
      } catch (_) {}
    },
  });
}

async function handleStreamRequest(event, mode, id) {
  const client = await resolveTargetClient(event.clientId);
  if (!client) {
    return new Response('TGCloud client window is not active.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  const rangeHeader = event.request.headers.get('range');
  const url = new URL(event.request.url);

  let meta;
  let port;
  try {
    const result = await openStreamViaBridge(client, {
      type: 'TGCLOUD_STREAM_OPEN',
      mode,
      id: decodeURIComponent(id),
      rangeHeader,
      search: url.search,
    });
    meta = result.meta;
    port = result.port;
  } catch (err) {
    return new Response(err && err.message ? err.message : 'Stream bridge failed.', {
      status: 502,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  if (!meta.ok) {
    try {
      port.close();
    } catch (_) {}
    return new Response(meta.message || 'Stream unavailable', {
      status: meta.status || 404,
      headers: meta.headers || { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  const headers = new Headers(meta.headers || {});
  if (meta.status === 204 || meta.empty) {
    try {
      port.close();
    } catch (_) {}
    return new Response(null, {
      status: meta.status || 200,
      headers,
    });
  }

  const body = createPullStream(port);
  return new Response(body, {
    status: meta.status || 200,
    statusText: meta.statusText || (meta.status === 206 ? 'Partial Content' : 'OK'),
    headers,
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return;
  }

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  if (url.pathname === '/sw-ping') {
    event.respondWith(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    return;
  }

  if (url.pathname.startsWith('/sw-stream/')) {
    const fileId = url.pathname.slice('/sw-stream/'.length);
    if (fileId) {
      event.respondWith(handleStreamRequest(event, 'stream', fileId));
    }
    return;
  }

  if (url.pathname.startsWith('/sw-download/')) {
    const transferId = url.pathname.slice('/sw-download/'.length);
    if (transferId) {
      event.respondWith(handleStreamRequest(event, 'download', transferId));
    }
  }
});
