#!/usr/bin/env node
/**
 * Dependency-free secret scanner for the repository before publishing.
 * It reports `file:line [rule]` without echoing the matched value.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP_DIRS = new Set([
  '.git', '.dsh-project-memory', '.dsh', 'node_modules', 'dist', 'coverage', '.vscode-test', 'out',
]);
// High-confidence credential shapes: any hit fails the scan.
const FAIL_RULES = [
  ['private-key', /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g],
  [
    'dsh-browser-session-secret',
    /client-connection\/browser-session:[\s\S]{0,400}?secret:\s*["']?[A-Za-z0-9_-]{43}(?![\w-])/g,
  ],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/g],
  ['openai-anthropic-key', /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{24,}\b/g],
  ['aws-access-key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g],
  ['npm-token', /\bnpm_[A-Za-z0-9]{36}\b/g],
  ['openvsx-token', /\bovsxat_[A-Za-z0-9_-]{16,}\b/g],
  ['jwt', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g],
  ['bearer-token', /\bBearer\s+[A-Za-z0-9._-]{24,}\b/g],
  [
    'pat-assignment',
    /(?:VSCE_PAT|OVSX_PAT|AZURE_DEVOPS_EXT_PAT|GITHUB_TOKEN|OPENAI_API_KEY|ANTHROPIC_API_KEY)["']?\s*[:=]\s*["']?(?!<|\$|%|\{|你的|paste|your)[A-Za-z0-9_-]{24,}/gi,
  ],
];

// Things that deserve a human look but may be intentional (fail=false).
const WARN_RULES = [
  ['windows-user-path', /[A-Za-z]:\\Users\\(?!<|%|\$)[^\\\s"'`]+/g],
  ['linux-home-path', /\/home\/(?!<|\$|user\b)[A-Za-z0-9._-]+/g],
  ['email-address', /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g],
];

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      yield* walk(join(dir, entry.name));
    } else if (entry.isFile()) {
      yield join(dir, entry.name);
    }
  }
}

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) if (text.charCodeAt(i) === 10) line += 1;
  return line;
}

function scanRule(rule, text, file, findings, severity) {
  const [id, regex] = rule;
  regex.lastIndex = 0;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const line = lineOf(text, match.index);
    const value = match[0];
    if (value === '') { regex.lastIndex += 1; continue; }
    // `git@github.com:<owner>/<repo>` is a public SSH remote, not an email/secret.
    if (id === 'email-address' && value === 'git@github.com') continue;
    findings.push({ severity, file, line, id, len: value.length });
  }
}

function parseArgs(argv) {
  const options = { root: ROOT, strict: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--strict') {
      options.strict = true;
    } else if (argv[i] === '--root' && argv[i + 1]) {
      options.root = resolve(argv[i + 1]);
      i += 1;
    } else {
      throw new Error(`unknown or incomplete argument: ${argv[i]}`);
    }
  }
  return options;
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(String(error.message || error));
    process.exitCode = 2;
    return;
  }
  const root = options.root;
  const findings = [];
  let scanned = 0;
  for (const file of walk(root)) {
    let buffer;
    try { buffer = readFileSync(file); } catch { continue; }
    if (buffer.includes(0)) continue;
    const text = buffer.toString('utf8');
    scanned += 1;
    const relativePath = relative(root, file).replace(/\\/g, '/');
    for (const rule of FAIL_RULES) scanRule(rule, text, relativePath, findings, 'FAIL');
    for (const rule of WARN_RULES) scanRule(rule, text, relativePath, findings, 'WARN');

    // Generic IPv4 addresses: loopback is fine, anything else is worth a look.
    const ipv4 = /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g;
    let match;
    while ((match = ipv4.exec(text)) !== null) {
      // Loopback and the documentation phrase "bind 0.0.0.0" are not private endpoints.
      if (match[0].startsWith('127.') || match[0] === '0.0.0.0') continue;
      findings.push({ severity: 'WARN', file: relativePath, line: lineOf(text, match.index), id: 'ip-address', len: match[0].length });
    }
  }

  const failed = findings.filter((f) => f.severity === 'FAIL');
  const warned = findings.filter((f) => f.severity === 'WARN');
  console.log(`Scanned ${scanned} text files under ${root}`);
  for (const finding of [...failed, ...warned]) {
    console.log(`${finding.severity} ${finding.file}:${finding.line} [${finding.id}] (${finding.len} chars, value redacted)`);
  }
  if (failed.length || warned.length) {
    console.log(`Findings: ${failed.length} FAIL, ${warned.length} WARN`);
  } else {
    console.log('No credential or privacy findings.');
  }
  if (warned.length && !failed.length && options.strict) {
    console.log('Strict mode: WARN findings block release.');
  }
  process.exitCode = failed.length || (options.strict && warned.length) ? 1 : 0;
}

main();
