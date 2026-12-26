'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'scan-secrets.mjs');

function fixture(t, files) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'dsh-xl-xlx-scan-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return root;
}

function scan(root, ...args) {
  return spawnSync(process.execPath, [SCRIPT, '--root', root, ...args], { encoding: 'utf8' });
}

test('clean text reports no credential or privacy findings', (t) => {
  const root = fixture(t, { 'README.md': '# clean\n' });
  const result = scan(root, '--strict');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /No credential or privacy findings\./);
});

test('scanner reads .pem/.key files and detects DSH browser-session secrets without echoing them', (t) => {
  const dshSecret = 'A'.repeat(43);
  const privateKeyHeader = ['-----BEGIN', 'PRIVATE KEY-----'].join(' ');
  const awsKey = ['AKIA', 'ABCDEFGHIJKLMNOP'].join('');
  const root = fixture(t, {
    'leaked.pem': `${privateKeyHeader}\nMIIBfake\n`,
    'server.key': `aws_access_key_id=${awsKey}\n`,
    'home/.credentials.yaml': `client-connection/browser-session:\n  secret: ${dshSecret}\n`,
  });
  const result = scan(root, '--strict');
  assert.equal(result.status, 1);
  assert.match(result.stdout, /leaked\.pem:1 \[private-key\]/);
  assert.match(result.stdout, /server\.key:1 \[aws-access-key\]/);
  assert.match(result.stdout, /home\/\.credentials\.yaml:1 \[dsh-browser-session-secret\]/);
  assert.equal(result.stdout.includes(dshSecret), false);
  assert.equal(result.stdout.includes(awsKey), false);
});

test('--strict treats privacy warnings as a failed release gate', (t) => {
  const email = ['alice', 'example.com'].join('@');
  const internalIp = [192, 168, 1, 20].join('.');
  const root = fixture(t, { 'notes.md': `Contact ${email} or ${internalIp} please.\n` });
  const relaxed = scan(root);
  assert.equal(relaxed.status, 0);
  assert.match(relaxed.stdout, /0 FAIL, 2 WARN/);
  const strict = scan(root, '--strict');
  assert.equal(strict.status, 1);
  assert.match(strict.stdout, /Strict mode: WARN findings block release\./);
});
