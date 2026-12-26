'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { checkProxyRequest, isAllowedOrigin } = require('../lib/proxy-guard');

const PORT = 7411;
const own = (extra = {}) => ({ host: `127.0.0.1:${PORT}`, ...extra });

test('allows the proxy origin, localhost and direct navigation', () => {
  assert.equal(checkProxyRequest(own(), PORT).ok, true);
  assert.equal(checkProxyRequest({ host: `localhost:${PORT}` }, PORT).ok, true);
  assert.equal(checkProxyRequest(own({ origin: `http://127.0.0.1:${PORT}` }), PORT).ok, true);
  assert.equal(checkProxyRequest(own({ origin: `http://localhost:${PORT}` }), PORT).ok, true);
  assert.equal(checkProxyRequest(own({ 'sec-fetch-site': 'same-origin' }), PORT).ok, true);
  assert.equal(checkProxyRequest(own({ 'sec-fetch-site': 'none' }), PORT).ok, true);
});

test('rejects foreign Host headers (DNS rebinding)', () => {
  assert.equal(checkProxyRequest({ host: `evil.test:${PORT}` }, PORT).ok, false);
  assert.equal(checkProxyRequest({ host: `127.0.0.1:${PORT + 1}` }, PORT).ok, false);
  assert.equal(checkProxyRequest({ host: '127.0.0.1' }, PORT).ok, false);
  assert.equal(checkProxyRequest({}, PORT).ok, false);
  assert.equal(checkProxyRequest({ host: `evil.test:${PORT}`, origin: `http://127.0.0.1:${PORT}` }, PORT).ok, false);
});

test('rejects cross-origin requests even when the Host is loopback', () => {
  assert.equal(checkProxyRequest(own({ origin: 'https://evil.test' }), PORT).ok, false);
  assert.equal(checkProxyRequest(own({ origin: 'null' }), PORT).ok, false);
  assert.equal(checkProxyRequest(own({ origin: 'http://127.0.0.1' }), PORT).ok, false);
  assert.equal(checkProxyRequest(own({ origin: `https://127.0.0.1:${PORT}` }), PORT).ok, false);
  assert.equal(checkProxyRequest(own({ origin: `http://127.0.0.1:${PORT + 1}` }), PORT).ok, false);
  assert.equal(checkProxyRequest(own({ origin: `http://127.0.0.1:${PORT}.evil.test` }), PORT).ok, false);
  assert.equal(isAllowedOrigin(['http://127.0.0.1:7411'], PORT), false);
});

test('rejects cross-site fetch metadata', () => {
  assert.equal(checkProxyRequest(own({ 'sec-fetch-site': 'cross-site' }), PORT).ok, false);
  assert.equal(checkProxyRequest(own({ 'sec-fetch-site': 'same-site' }), PORT).ok, false);
  assert.equal(
    checkProxyRequest(own({ origin: `http://127.0.0.1:${PORT}`, 'sec-fetch-site': 'cross-site' }), PORT).ok,
    false,
  );
});

test('blocked results carry a 403 status and a reason', () => {
  const result = checkProxyRequest({ host: 'evil.test' }, PORT);
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(typeof result.reason, 'string');
  assert.ok(result.reason.length > 0);
});
