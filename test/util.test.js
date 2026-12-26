'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { clampInteger, escapeHtml, tokenEquals } = require('../lib/util');

test('clampInteger clamps, rounds and falls back on bad input', () => {
  assert.equal(clampInteger('7500', 7411, 1, 65531), 7500);
  assert.equal(clampInteger(7412.6, 7411, 1, 65531), 7413);
  assert.equal(clampInteger(0, 7411, 1, 65531), 1);
  assert.equal(clampInteger(99999, 7411, 1, 65531), 65531);
  assert.equal(clampInteger('not a number', 7411, 1, 65531), 7411);
  assert.equal(clampInteger(undefined, 30, 1, 3650), 30);
  assert.equal(clampInteger(null, 7411, 1, 65531), 7411);
  assert.equal(clampInteger('', 7411, 1, 65531), 7411);
  assert.equal(clampInteger('   ', 7411, 1, 65531), 7411);
  assert.equal(clampInteger([], 7411, 1, 65531), 7411);
  assert.equal(clampInteger(true, 30, 1, 3650), 30);
});

test('escapeHtml escapes all HTML metacharacters', () => {
  assert.equal(
    escapeHtml('<a b="c">&\'</a>'),
    '&lt;a b=&quot;c&quot;&gt;&amp;&#39;&lt;/a&gt;',
  );
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeHtml('状态'), '状态');
});

test('tokenEquals accepts only identical strings', () => {
  assert.equal(tokenEquals('abc123', 'abc123'), true);
  assert.equal(tokenEquals('abc123', 'abc124'), false);
  assert.equal(tokenEquals('abc123', 'abc1234'), false);
  assert.equal(tokenEquals('abc123', undefined), false);
  assert.equal(tokenEquals(undefined, 'abc123'), false);
});
