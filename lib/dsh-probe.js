'use strict';

// Unauthenticated DSH Host responses: old hosts use plain text, new hosts use a
// login page titled "Connect to this Host". Authenticated SPA responses are
// identified by their <title> so an unrelated local HTTP service is not
// mistaken for DSH (the proxy would otherwise send it the session cookie).
const DSH_AUTH_HINTS = ['dsh web authentication required', 'connect to this host'];
const DSH_PAGE_TITLE = /<title>\s*deepseek harness\s*<\/title>/i;

function isDshResponse(statusCode, body) {
  const text = String(body || '');
  if (statusCode === 200) return DSH_PAGE_TITLE.test(text);
  if (statusCode !== 401) return false;
  const lower = text.toLowerCase();
  return DSH_AUTH_HINTS.some((hint) => lower.includes(hint));
}

module.exports = { DSH_AUTH_HINTS, isDshResponse };
