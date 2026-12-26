'use strict';

// The proxy mints a DSH browser-session cookie for every forwarded request.
// Browsers let any website send requests to 127.0.0.1, so without this guard a
// hostile page could drive the local DSH API (CSRF / DNS rebinding) with that
// cookie attached. Only the proxy's own origin, or a direct top-level navigation
// without an Origin, may use it.
const LOCAL_HOSTNAMES = ['127.0.0.1', 'localhost'];

function isAllowedOrigin(origin, listenPort) {
  if (origin === undefined) return true;
  if (typeof origin !== 'string') return false;
  const value = origin.trim().toLowerCase().replace(/\/$/, '');
  return LOCAL_HOSTNAMES.some((host) => value === `http://${host}:${listenPort}`);
}

/** @returns {{ok: true} | {ok: false, status: number, reason: string}} */
function checkProxyRequest(headers, listenPort) {
  const h = headers || {};
  const host = typeof h.host === 'string' ? h.host.trim().toLowerCase() : '';
  if (!LOCAL_HOSTNAMES.some((name) => host === `${name}:${listenPort}`)) {
    return { ok: false, status: 403, reason: 'unexpected host' };
  }
  if (!isAllowedOrigin(h.origin, listenPort)) {
    return { ok: false, status: 403, reason: 'cross-origin request blocked' };
  }
  if (h['sec-fetch-site'] !== undefined) {
    const site = String(h['sec-fetch-site']).trim().toLowerCase();
    if (site !== 'same-origin' && site !== 'none') {
      return { ok: false, status: 403, reason: 'cross-site request blocked' };
    }
  }
  return { ok: true };
}

module.exports = { checkProxyRequest, isAllowedOrigin };
