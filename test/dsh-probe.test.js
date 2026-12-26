'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isDshResponse } = require('../lib/dsh-probe');

test('recognises an authenticated DSH SPA response by its title', () => {
  assert.equal(isDshResponse(200, '<!doctype html><html><head><title>DeepSeek Harness</title></head>'), true);
  assert.equal(isDshResponse(200, '<title>deepseek harness</title>'), true);
  assert.equal(isDshResponse(200, '<title>  DeepSeek Harness  </title>'), true);
});

test('does not mistake an unrelated 200 response for DSH', () => {
  assert.equal(isDshResponse(200, '<title>Some other local app</title>'), false);
  assert.equal(isDshResponse(200, 'OK'), false);
  assert.equal(isDshResponse(200, ''), false);
});

test('recognises DSH login pages only for status 401', () => {
  assert.equal(isDshResponse(401, '<title>Connect to this Host</title>'), true);
  assert.equal(isDshResponse(401, 'dsh web authentication required'), true);
  assert.equal(isDshResponse(401, '<title>Sign in</title>'), false);
  assert.equal(isDshResponse(403, '<title>Connect to this Host</title>'), false);
  assert.equal(isDshResponse(500, ''), false);
});
