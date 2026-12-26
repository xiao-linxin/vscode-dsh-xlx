'use strict';
// DSH XLX —— 把 DSH 官方 Web UI 原样嵌进 VS Code 侧栏。
//
// 认证原理：DSH Host 的浏览器会话是「启动 token 换 dsh-auth-* cookie」。
// token 只在 Host 进程内存里（日志已脱敏成 ****），但 $DSH_HOME/.credentials.yaml
// 存着签 cookie 的密钥 client-connection/browser-session.secret：
//   cookie 名 = dsh-auth-<base64url(sha256(authority))>
//   cookie 值 = v1.<base64url(payload)>.<base64url(hmac-sha256(secret, payload_b64))>
//   payload   = { version:1, authority:"127.0.0.1:<port>", issuedAt, expiresAt }
// 于是本地反代替客户端带 cookie 访问上游，webview 里的 iframe 只跟 127.0.0.1 的代理说话。

const vscode = require('vscode');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { isDshResponse } = require('./lib/dsh-probe');
const { checkProxyRequest } = require('./lib/proxy-guard');
const { clampInteger, escapeHtml, tokenEquals } = require('./lib/util');

const DEFAULT_PORTS = [63425, 3080];
const PORT_CACHE_KEY = 'dshWebui.lastUpstreamPort';

let extContext;   // vscode.ExtensionContext
let log;          // vscode.OutputChannel
let mirror;       // Mirror | undefined
let view;         // vscode.WebviewView | undefined
let status = 'idle';
let watchdog;         // NodeJS.Timeout | undefined
let retryTimer;       // NodeJS.Timeout | undefined
let recovering = false;
let lastUpstreamPort; // number | undefined
let starting;          // Promise<Mirror | undefined> | undefined
let lifecycle = 0;     // bumped by every start/stop; stale async starts see the mismatch and exit

const b64u = (buf) => Buffer.from(buf).toString('base64')
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function dshHome() {
  const env = process.env.DSH_HOME;
  return env && env.trim() ? env.trim() : path.join(os.homedir(), '.dsh');
}

function config() {
  const c = vscode.workspace.getConfiguration('dshWebui');
  return {
    autoStart: c.get('autoStart', true),
    listenPort: clampInteger(c.get('listenPort', 7411), 7411, 1, 65531),
    upstreamPort: clampInteger(c.get('upstreamPort', 0), 0, 0, 65535),
    cookieDays: clampInteger(c.get('cookieDays', 30), 30, 1, 3650),
    autoRecover: c.get('autoRecover', true),
  };
}

function mintCookie(authority, days) {
  const file = path.join(dshHome(), '.credentials.yaml');
  const yaml = fs.readFileSync(file, 'utf8');
  const m = yaml.match(/client-connection\/browser-session:[\s\S]{0,400}?secret:\s*([A-Za-z0-9_-]{43})/);
  if (!m) throw new Error(`未在 ${file} 里找到 client-connection/browser-session 密钥`);
  const secret = Buffer.from(m[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const now = Date.now();
  const payload = { version: 1, authority, issuedAt: now, expiresAt: now + days * 86400000 };
  const body = b64u(JSON.stringify(payload));
  const sig = b64u(crypto.createHmac('sha256', secret).update(body).digest());
  const name = 'dsh-auth-' + b64u(crypto.createHash('sha256').update(authority).digest());
  return `${name}=v1.${body}.${sig}`;
}

/** 从 DSH 桌面端日志里取最近一次 `dsh web: http://127.0.0.1:PORT/?token=…` 的端口。 */
function portFromLogs() {
  const dir = path.join(dshHome(), 'logs');
  let entries;
  try {
    entries = fs.readdirSync(dir)
      .filter((n) => /^desktop-next.*\.(jsonl|log)$/.test(n))
      .map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs }))
      .sort((a, b) => b.t - a.t)
      // 日志会按大小轮转：DSH 桌面端常连续跑几天，启动行早就不在最新四个文件里了。
      .slice(0, 16);
  } catch {
    return [];
  }
  const re = /dsh web: http:\/\/127\.0\.0\.1:(\d+)\//g;
  const hits = [];
  for (const e of entries) {
    // 启动行以前在文件开头（每次启动新建文件），现在同一文件按 runId 连续追加，
    // 最近一次启动行落在尾部。头尾各读一段：头部兜住老日志，尾部兜住当前端口。
    let text;
    try {
      const file = path.join(dir, e.n);
      const size = fs.statSync(file).size;
      const HEAD = 256 * 1024;
      const TAIL = 2 * 1024 * 1024;
      const fd = fs.openSync(file, 'r');
      try {
        if (size <= HEAD + TAIL) {
          const buf = Buffer.alloc(size);
          if (size > 0) fs.readSync(fd, buf, 0, size, 0);
          text = buf.toString('utf8');
        } else {
          const head = Buffer.alloc(HEAD);
          fs.readSync(fd, head, 0, HEAD, 0);
          const tail = Buffer.alloc(TAIL);
          fs.readSync(fd, tail, 0, TAIL, size - TAIL);
          text = head.toString('utf8') + '\n' + tail.toString('utf8');
        }
      } finally { fs.closeSync(fd); }
    } catch { continue; }
    let m;
    while ((m = re.exec(text)) !== null) hits.push({ port: Number(m[1]), t: e.t, at: m.index });
  }
  hits.sort((a, b) => (b.t - a.t) || (b.at - a.at));
  return hits.map((h) => h.port);   // 最近的在前
}

/** 正在运行的 DSH 进程监听在哪些回环端口（日志丢了、端口变了时的兜底）。 */
function portFromProcesses() {
  if (process.platform !== 'win32') return [];
  let pids = [];
  try {
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq DSH NEXT.exe', '/FO', 'CSV', '/NH'],
      { encoding: 'utf8', timeout: 5000, windowsHide: true });
    for (const line of out.split(/\r?\n/)) {
      const m = /^"([^"]+)","(\d+)"/.exec(line.trim());
      if (m) pids.push(Number(m[2]));
    }
  } catch { return []; }
  if (!pids.length) return [];
  const ports = [];
  try {
    const out = execFileSync('netstat', ['-ano', '-p', 'TCP'],
      { encoding: 'utf8', timeout: 6000, windowsHide: true });
    for (const line of out.split(/\r?\n/)) {
      const m = /^\s*TCP\s+(?:127\.0\.0\.1|0\.0\.0\.0):(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$/.exec(line);
      if (!m) continue;
      if (!pids.includes(Number(m[2]))) continue;
      const port = Number(m[1]);
      if (!ports.includes(port)) ports.push(port);
    }
  } catch { /* 没有 netstat 就只靠日志 */ }
  return ports;
}

function cachedPort() {
  const v = extContext?.globalState?.get(PORT_CACHE_KEY);
  return Number.isInteger(v) && v > 0 ? v : 0;
}

function rememberPort(port) {
  if (!port) return;
  void extContext?.globalState?.update(PORT_CACHE_KEY, port);
}

function probe(port, timeoutMs = 1200) {
  return new Promise((resolve) => {
    if (!Number.isInteger(port) || port < 1 || port > 65535) return resolve(false);
    const req = http.request(
      { host: '127.0.0.1', port, path: '/', method: 'GET', timeout: timeoutMs },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { if (body.length < 512) body += c; });
        res.on('end', () => {
          resolve(isDshResponse(res.statusCode, body));
        });
      },
    );
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
    req.end();
  });
}

/**
 * DSH 桌面端把自己要监听的端口记在 $DSH_HOME/desktop-preferences.json 的 `port`：
 * 0 = 每次启动由系统分配（出厂默认），>0 = 固定监听该端口。这是端口的权威来源，
 * 比从日志回扫和 netstat 推断都直接；读到非 0 值时先验它，验不过再走其余兜底。
 */
function portFromPreferences() {
  try {
    const file = path.join(dshHome(), 'desktop-preferences.json');
    const prefs = JSON.parse(fs.readFileSync(file, 'utf8'));
    const port = Number(prefs.port);
    return Number.isInteger(port) && port > 0 ? [port] : [];
  } catch {
    return [];
  }
}

async function discoverUpstream(configured, cached) {
  const candidates = [];
  const push = (p) => {
    if (Number.isInteger(p) && p > 0 && p <= 65535 && !candidates.includes(p)) candidates.push(p);
  };
  // 顺序：桌面端配置的固定端口 → 上次成功的端口 → 用户配置 → 日志 → 进程监听 → 历史默认值。
  // 每一项都靠 probe() 验真，猜错只会多花一两百毫秒。
  for (const p of portFromPreferences()) push(p);
  push(cached);
  push(configured);
  for (const p of portFromLogs()) push(p);
  for (const p of portFromProcesses()) push(p);
  for (const p of DEFAULT_PORTS) push(p);
  for (const p of candidates) {
    if (await probe(p)) return p;
  }
  return undefined;
}

class Mirror {
  constructor(upstreamPort, listenPort, cookie) {
    this.upstreamPort = upstreamPort;
    this.listenPort = listenPort;
    this.cookie = cookie;
    // Loopback channel for the DSH host plugin (dsh-open-in-editor): a
    // `vscode://` URL has to go through ShellExecute and may land in another
    // window, while this endpoint is answered by *this* window's extension
    // host. The token keeps other local processes from driving the editor.
    this.token = crypto.randomBytes(16).toString('hex');
    this.server = http.createServer((req, res) => this.forward(req, res));
    this.server.on('upgrade', (req, socket, head) => this.tunnel(req, socket, head));
    this.tunnels = new Set();
    this.stopping = undefined;
  }

  headersFor(req) {
    const headers = Object.assign({}, req.headers);
    const origin = `http://127.0.0.1:${this.upstreamPort}`;
    headers.host = `127.0.0.1:${this.upstreamPort}`;   // cookie 的 authority 必须与上游一致
    // DSH 有 Host/Origin 栅栏：Origin 与 authority 不一致直接 403（正文 "forbidden"）。
    // 浏览器从 http://127.0.0.1:<listenPort> 发出的 POST 与 WebSocket 都带 Origin，
    // 所以必须改写成上游的 authority，否则页面能加载、但 /api 与 remote.mux 全挂（表现为「重新连接中」）。
    if (headers.origin !== undefined) headers.origin = origin;
    if (headers.referer !== undefined) {
      try {
        const u = new URL(headers.referer);
        headers.referer = origin + u.pathname + u.search;
      } catch {
        headers.referer = origin + '/';
      }
    }
    if (headers['sec-fetch-site'] !== undefined) headers['sec-fetch-site'] = 'same-origin';
    delete headers.cookie;
    delete headers['accept-encoding'];
    headers.cookie = this.cookie;
    return headers;
  }

  forward(req, res) {
    const verdict = checkProxyRequest(req.headers, this.listenPort);
    if (!verdict.ok) {
      res.writeHead(verdict.status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end(`DSH XLX: ${verdict.reason}\n`);
      req.resume();
      return;
    }
    if (this.handleLocal(req, res)) return;
    const up = http.request({
      host: '127.0.0.1', port: this.upstreamPort, method: req.method, path: req.url, headers: this.headersFor(req),
    }, (upRes) => {
      const headers = Object.assign({}, upRes.headers);
      if (headers['set-cookie']) delete headers['set-cookie'];   // 不让上游 cookie 污染代理源
      delete headers['strict-transport-security'];
      res.writeHead(upRes.statusCode || 502, headers);
      upRes.pipe(res);
    });
    up.on('error', (err) => {
      noteUpstreamDown('http ' + (err.code || err.message));
      if (res.headersSent) {
        res.destroy();
        return;
      }
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end(`DSH XLX: 连不上上游 127.0.0.1:${this.upstreamPort}\n${err.message}\n`);
    });
    req.on('error', () => up.destroy());
    req.pipe(up);
  }

  tunnel(req, socket, head) {
    socket.on('error', () => {});
    const verdict = checkProxyRequest(req.headers, this.listenPort);
    if (!verdict.ok) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      socket.destroy();
      return;
    }
    const upstream = net.connect(this.upstreamPort, '127.0.0.1', () => {
      const headers = this.headersFor(req);
      headers.connection = 'Upgrade';
      headers.upgrade = req.headers.upgrade || 'websocket';
      const lines = [`${req.method} ${req.url} HTTP/1.1`];
      for (const [k, v] of Object.entries(headers)) {
        if (Array.isArray(v)) v.forEach((x) => lines.push(`${k}: ${x}`));
        else if (v !== undefined) lines.push(`${k}: ${v}`);
      }
      upstream.write(lines.join('\r\n') + '\r\n\r\n');
      if (head && head.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    // server.close()/closeAllConnections() do not tear down sockets after an HTTP upgrade.
    this.tunnels.add(socket);
    this.tunnels.add(upstream);
    const cleanup = () => {
      this.tunnels.delete(socket);
      this.tunnels.delete(upstream);
    };
    upstream.on('error', (err) => {
      noteUpstreamDown('ws ' + (err && err.code ? err.code : 'error'));
      socket.destroy();
    });
    upstream.on('close', () => { cleanup(); socket.destroy(); });
    socket.on('close', () => { cleanup(); upstream.destroy(); });
  }

  /**
   * Local endpoints the DSH plugin talks to directly, in front of the proxy:
   * `GET /__dsh/ping`, `POST /__dsh/open` (JSON `{token, uri, line, column}`),
   * `POST /__dsh/reveal` (JSON `{token, uri}`) and `POST /__dsh/pick-workspace`.
   * Returns true when the request was answered here.
   */
  handleLocal(req, res) {
    const url = req.url || '';
    if (!url.startsWith('/__dsh/')) return false;
    const send = (statusCode, payload) => {
      if (res.writableEnded) return;
      res.writeHead(statusCode, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(JSON.stringify(payload));
    };
    if (url === '/__dsh/ping' && req.method === 'GET') {
      send(200, { ok: true, port: this.listenPort, pid: process.pid });
      return true;
    }
    const action = {
      '/__dsh/open': 'open',
      '/__dsh/reveal': 'reveal',
      '/__dsh/pick-workspace': 'pick-workspace',
    }[url];
    if (!action || req.method !== 'POST') {
      send(404, { ok: false, error: 'unknown local endpoint' });
      return true;
    }
    this.readLocalJson(req, res, async (body) => {
      if (!body || !tokenEquals(this.token, body.token)) {
        send(403, { ok: false, error: 'bad token' });
        return;
      }
      try {
        if (action === 'open') {
          const uri = await openTarget(body.uri, Number(body.line), Number(body.column));
          send(200, { ok: true, uri });
        } else if (action === 'reveal') {
          const uri = await revealTarget(body.uri);
          send(200, { ok: true, uri });
        } else {
          send(200, await pickWorkspaceFile());
        }
      } catch (error) {
        send(500, { ok: false, error: String(error?.message ?? error) });
      }
    });
    return true;
  }

  /** Read a small JSON body for the loopback control endpoints (64 KiB cap). */
  readLocalJson(req, res, handle) {
    const chunks = [];
    let size = 0;
    let finished = false;
    req.on('data', (chunk) => {
      if (finished) return;
      size += chunk.length;
      if (size > 64 * 1024) {
        finished = true;
        if (!res.headersSent) {
          res.writeHead(413, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
          res.end(JSON.stringify({ ok: false, error: 'request body too large' }));
        }
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', () => { finished = true; });
    req.on('end', () => {
      if (finished) return;
      finished = true;
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      } catch {
        if (!res.headersSent) {
          res.writeHead(400, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
          res.end(JSON.stringify({ ok: false, error: 'invalid json' }));
        }
        return;
      }
      void handle(body);
    });
  }

  start() {
    return new Promise((resolve, reject) => {
      const onError = (err) => reject(err);
      this.server.once('error', onError);
      this.server.listen(this.listenPort, '127.0.0.1', () => {
        this.server.removeListener('error', onError);
        resolve(this.listenPort);
      });
    });
  }

  stop() {
    if (!this.stopping) {
      this.stopping = new Promise((resolve) => {
        for (const socket of this.tunnels) socket.destroy();
        if (!this.server.listening) {
          resolve();
          return;
        }
        this.server.close(() => resolve());
        this.server.closeAllConnections?.();
      });
    }
    return this.stopping;
  }
}

function proxyUrl() {
  return mirror ? `http://127.0.0.1:${mirror.listenPort}/` : undefined;
}

function htmlForWebview(body, framePort) {
  const nonce = crypto.randomBytes(8).toString('hex');
  const frameSource = framePort ? `http://127.0.0.1:${framePort}` : "'none'";
  const csp = [
    "default-src 'none'",
    `frame-src ${frameSource}`,
    `style-src 'nonce-${nonce}'`,
    `script-src 'nonce-${nonce}'`,
  ].join('; ');
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<style nonce="${nonce}">
  html,body{margin:0;padding:0;height:100%;background:var(--vscode-editor-background);color:var(--vscode-foreground);font:13px/1.6 var(--vscode-font-family);}
  iframe{border:0;width:100%;height:100%;display:block;}
  .card{padding:16px 18px;}
  .card h3{margin:0 0 8px;font-size:13px;}
  .card p{margin:6px 0;opacity:.85;}
  code{font-family:var(--vscode-editor-font-family);background:var(--vscode-textCodeBlock-background);padding:1px 5px;border-radius:3px;}
  button{margin-top:10px;padding:4px 12px;border:1px solid var(--vscode-button-border,transparent);background:var(--vscode-button-background);color:var(--vscode-button-foreground);border-radius:2px;cursor:pointer;}
</style></head><body>${body}</body></html>`;
}

function errorHtml(message, hint) {
  return `<div class="card"><h3>DSH 侧栏暂时没连上</h3>
<p>${message}</p>${hint ? `<p>${hint}</p>` : ''}
<p>日志：命令面板 → <code>DSH XLX: 显示日志</code>；重试：<code>DSH XLX: 重启本地代理</code>。</p></div>`;
}

function iframeHtml(url) {
  return `<iframe src="${url}" allow="clipboard-read; clipboard-write"></iframe>`;
}

function render() {
  if (!view) return;
  const url = proxyUrl();
  const framePort = mirror ? mirror.listenPort : 0;
  view.webview.html = url
    ? htmlForWebview(iframeHtml(url), framePort)
    : htmlForWebview(errorHtml(`状态：<code>${escapeHtml(status)}</code>`), 0);
  view.description = mirror ? `${mirror.upstreamPort} → ${mirror.listenPort}` : '未连接';
  view.title = mirror ? 'DSH XLX' : 'DSH XLX（未连接）';
}

function startMirror() {
  if (mirror) return Promise.resolve(mirror);
  if (starting) return starting;
  const seq = ++lifecycle;
  const run = doStartMirror(seq);
  starting = run;
  const clear = () => { if (starting === run) starting = undefined; };
  void run.then(clear, clear);
  return run;
}

async function doStartMirror(seq) {
  try {
    const cfg = config();
    cancelRetry();
    status = '探测 DSH Host…';
    log.appendLine(`[${new Date().toISOString()}] 探测上游…（配置端口=${cfg.upstreamPort || '自动'}）`);
    const port = await discoverUpstream(cfg.upstreamPort, cachedPort());
    if (seq !== lifecycle) return undefined;
    if (!port) {
      status = '没找到 DSH Host';
      log.appendLine('未发现可用的 DSH Host：桌面端是否在运行？');
      render();
      scheduleRetry();
      return undefined;
    }
    log.appendLine(`上游 = 127.0.0.1:${port}`);
    let cookie;
    try {
      cookie = mintCookie(`127.0.0.1:${port}`, cfg.cookieDays);
    } catch (error) {
      status = `读取 DSH 登录凭据失败：${error?.message ?? error}`;
      log.appendLine(`[auth] ${status}`);
      render();
      scheduleRetry();
      return undefined;
    }
    log.appendLine(`已用 .credentials.yaml 的 browser-session 密钥自铸 cookie（${cfg.cookieDays} 天）`);
    // 监听端口被占用（常见：旧实例或另一个 IDE 占着 7411）时顺延，最多试 5 个端口。
    let lastErr;
    for (let i = 0; i < 5; i += 1) {
      if (seq !== lifecycle) return undefined;
      const listenPort = cfg.listenPort + i;
      if (listenPort > 65535) break;
      const m = new Mirror(port, listenPort, cookie);
      try {
        await m.start();
        if (seq !== lifecycle) {
          await m.stop();
          return undefined;
        }
        mirror = m;
        status = 'ok';
        lastUpstreamPort = port;
        rememberPort(port);
        log.appendLine(`代理就绪 → http://127.0.0.1:${listenPort}/（上游 127.0.0.1:${port}）`);
        startWatchdog(port);
        void registerWithHost(port, m).catch(() => {});
        render();
        return m;
      } catch (err) {
        lastErr = err;
        if (err && err.code !== 'EADDRINUSE') break;
        log.appendLine(`端口 ${listenPort} 被占用，换下一个…`);
      }
    }
    if (seq !== lifecycle) return undefined;
    status = `代理起不来：${lastErr ? lastErr.message : '未知错误'}`;
    log.appendLine(`代理监听失败：${lastErr ? lastErr.code || lastErr.message : '未知错误'}`);
    render();
    scheduleRetry();
    return undefined;
  } catch (error) {
    if (seq !== lifecycle) return undefined;
    status = `启动失败：${error?.message ?? error}`;
    log.appendLine(`[start] ${error?.stack ?? error}`);
    render();
    scheduleRetry();
    return undefined;
  }
}

/**
 * Tell the DSH host plugin which loopback port this window listens on, so it can
 * deliver "open this file at line N" here instead of guessing a window through
 * the `vscode://` protocol handler. Failure is not fatal: the URI path remains.
 */
async function registerWithHost(upstreamPort, m) {
  const payload = JSON.stringify({
    port: m.listenPort,
    token: m.token,
    pid: process.pid,
    // Enough for the host plugin to pick *this* window for a given file: the
    // open workspace, its folders, and the remote authority (WSL windows).
    workspaceFile: vscode.workspace.workspaceFile?.toString() ?? null,
    folders: (vscode.workspace.workspaceFolders ?? []).map((folder) => ({
      uri: folder.uri.toString(),
      name: folder.name,
    })),
    remoteName: vscode.env.remoteName ?? null,
    title: vscode.workspace.name ?? null,
  });
  // 宿主的 /dsh-open-in-editor/* 同样过 webServer 的鉴权中间件：没有 cookie 一律 401。
  // 旧实现只吞响应、照样记 “reported to DSH”，窗口表因此始终为空。
  const cookie = m.cookie;
  let outcome;
  await new Promise((resolve) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port: upstreamPort,
        method: 'POST',
        path: '/dsh-open-in-editor/register',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
          cookie,
        },
        timeout: 3000,
      },
      (response) => {
        outcome = response.statusCode;
        response.resume();
        response.on('end', resolve);
      },
    );
    request.on('error', (error) => {
      outcome = error?.code ?? 'error';
      resolve();
    });
    request.on('timeout', () => {
      request.destroy();
      resolve();
    });
    request.end(payload);
  });
  log?.appendLine(
    `[register] window endpoint 127.0.0.1:${m.listenPort} → ${outcome === 200 ? 'ok' : outcome}`,
  );
}

function stopWatchdog() {
  if (watchdog) {
    clearInterval(watchdog);
    watchdog = undefined;
  }
}

function scheduleRetry() {
  if (retryTimer || !config().autoRecover) return;
  retryTimer = setTimeout(async () => {
    retryTimer = undefined;
    if (mirror) return;
    log.appendLine('再次探测 DSH Host…');
    await startMirror();
  }, 10000);
  if (typeof retryTimer.unref === 'function') retryTimer.unref();
}

function cancelRetry() {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = undefined;
  }
}

function startWatchdog(port) {
  stopWatchdog();
  let misses = 0;
  let ticks = 0;
  const timer = setInterval(() => {
    if (watchdog !== timer) return;
    const current = mirror;
    if (!current || current.upstreamPort !== port) return;
    ticks += 1;
    // Re-register now and then: the host plugin drops its window table when it
    // reloads, and a window that never restarts must still be reachable.
    if (ticks % 5 === 0) void registerWithHost(port, current).catch(() => {});
    probe(port, 900).then((alive) => {
      if (watchdog !== timer || mirror !== current) return;
      if (alive) {
        misses = 0;
        if (status !== 'ok') {
          status = 'ok';
          render();
        }
        return;
      }
      misses += 1;
      if (misses >= 2) void recover('watchdog');
    }, () => {});
  }, 4000);
  watchdog = timer;
  if (typeof timer.unref === 'function') timer.unref();
}

async function recover(reason) {
  if (recovering) return;
  if (!config().autoRecover) return;
  recovering = true;
  const before = lastUpstreamPort;
  try {
    log.appendLine(`[${new Date().toISOString()}] 上游不可用（${reason}），重新发现 DSH Host…`);
    status = 'DSH 已重启，正在重新发现…';
    render();
    stopWatchdog();
    await stopMirror();
    const m = await startMirror();
    if (m && lastUpstreamPort !== before) {
      log.appendLine(`上游端口已变化：${before || '?'} → ${lastUpstreamPort}，已重建代理`);
    }
  } finally {
    recovering = false;
  }
}

function noteUpstreamDown(reason) {
  if (!config().autoRecover) return;
  if (recovering) return;
  if (!mirror) return;
  void recover(reason);
}

function stopMirror() {
  lifecycle += 1;
  starting = undefined;
  stopWatchdog();
  cancelRetry();
  const m = mirror;
  mirror = undefined;
  status = 'stopped';
  return m ? m.stop() : Promise.resolve();
}

async function restart() {
  await stopMirror();
  return startMirror();
}

/**
 * `vscode://xiaolinxin.dsh-xl-xlx/open?uri=<file or vscode-remote uri>&line=&column=`
 *
 * The DSH host plugin (dsh-open-in-editor) delivers here: it can decide *which*
 * file and map the Windows/WSL path, but only a window can open a document
 * against the remote authority it is already attached to. `showTextDocument`
 * keeps the window and only moves the cursor.
 */
/**
 * Markdown 走 VS Code 默认打开方式（遵守 workbench.editorAssociations），
 * 让标签页右键菜单与在资源管理器里直接打开时一致（含「复制路径」等）。
 * Markdown 不支持目标行，所以只丢弃 line/column；其余文件仍走
 * showTextDocument，行号定位保持不变。
 */
function isMarkdownFile(uri) {
  return /\.mdx?$/i.test(uri.path);
}

async function openMarkdown(parsed) {
  try {
    await vscode.commands.executeCommand('vscode.open', parsed, { preview: false });
    return true;
  } catch (error) {
    log?.appendLine(`[open] markdown default open failed: ${error?.message ?? error}`);
    return false;
  }
}

async function openTarget(target, line, column) {
  if (typeof target !== 'string' || target.trim() === '') {
    throw new Error('missing uri');
  }
  const columnIndex = Number.isInteger(column) && column > 0 ? column - 1 : 0;
  const selection =
    Number.isInteger(line) && line > 0
      ? new vscode.Range(line - 1, columnIndex, line - 1, columnIndex)
      : undefined;
  const parsed = vscode.Uri.parse(target);
  log?.appendLine(`[open] ${target}${selection ? ` @${line}:${columnIndex + 1}` : ''}`);
  if (isMarkdownFile(parsed) && (await openMarkdown(parsed))) return target;
  await vscode.window.showTextDocument(parsed, { preview: false, selection });
  return target;
}

async function revealTarget(target) {
  if (typeof target !== 'string' || target.trim() === '') {
    throw new Error('missing uri');
  }
  const parsed = vscode.Uri.parse(target);
  log?.appendLine(`[reveal] ${target}`);
  await vscode.commands.executeCommand('revealInExplorer', parsed);
  return target;
}

/** Let the window's own file dialog pick a `.code-workspace` for the binding. */
async function pickWorkspaceFile() {
  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: true,
    canSelectFolders: false,
    canSelectMany: false,
    openLabel: '绑定',
    title: '选择要绑定到 DSH 工作区的 .code-workspace 文件',
    filters: { 'VS Code 工作区': ['code-workspace'] },
  });
  if (!picked || picked.length === 0) return { ok: false, canceled: true };
  log?.appendLine(`[pick] workspace file ${picked[0].toString()}`);
  return { ok: true, uri: picked[0].toString(), fsPath: picked[0].fsPath };
}

async function openFromUri(uri) {
  const params = new URLSearchParams(uri?.query ?? '');
  const action = String(uri?.path ?? '').replace(/\/+$/, '');
  if (action === '/ping') {
    log?.appendLine('[open] ping');
    return;
  }
  const target = params.get('uri');
  if (action === '/reveal') {
    if (!target) {
      vscode.window.showWarningMessage('DSH：显示链接缺少 uri 参数。');
      return;
    }
    try {
      await revealTarget(target);
    } catch (error) {
      const message = String(error?.message ?? error);
      log?.appendLine(`[reveal] failed: ${message}`);
      vscode.window.showWarningMessage(`DSH：无法在 VS Code 资源管理器中显示 ${target}（${message}）`);
    }
    return;
  }
  if (!target) {
    vscode.window.showWarningMessage('DSH：打开链接缺少 uri 参数。');
    return;
  }
  const line = Number(params.get('line'));
  const column = Number(params.get('column'));
  const columnIndex = Number.isInteger(column) && column > 0 ? column - 1 : 0;
  const selection =
    Number.isInteger(line) && line > 0
      ? new vscode.Range(line - 1, columnIndex, line - 1, columnIndex)
      : undefined;
  const parsed = vscode.Uri.parse(target);
  log?.appendLine(`[open] ${target}${selection ? ` @${line}:${columnIndex + 1}` : ''}`);
  try {
    if (isMarkdownFile(parsed) && (await openMarkdown(parsed))) return;
    await vscode.window.showTextDocument(parsed, { preview: false, selection });
  } catch (error) {
    const message = String(error?.message ?? error);
    log?.appendLine(`[open] failed: ${message}`);
    vscode.window.showWarningMessage(`DSH：无法在当前窗口打开 ${target}（${message}）`);
  }
}

function activate(context) {
  extContext = context;
  log = vscode.window.createOutputChannel('DSH XLX');
  context.subscriptions.push(log);

  const provider = {
    resolveWebviewView(webviewView) {
      view = webviewView;
      webviewView.webview.options = { enableScripts: true };
      render();
      if (!mirror && config().autoStart) {
        void startMirror();
      } else if (mirror) {
        // 侧栏重新可见时顺手验一次上游：DSH 可能在这期间重启过、换了端口。
        void probe(mirror.upstreamPort, 900).then((alive) => {
          if (!alive) void recover('view shown');
        }, () => {});
      }
    },
  };

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('dshWebui.view', provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('dshWebui.restart', async () => { await restart(); }),
    vscode.commands.registerCommand('dshWebui.showLog', () => log.show(true)),
    vscode.window.registerUriHandler({ handleUri: (uri) => openFromUri(uri) }),
    vscode.commands.registerCommand('dshWebui.openInBrowser', async () => {
      const url = proxyUrl();
      if (!url) {
        vscode.window.showWarningMessage('DSH 代理还没起来，先执行「DSH XLX: 重启本地代理」。');
        return;
      }
      await vscode.env.openExternal(vscode.Uri.parse(url));
    }),
    { dispose: () => { void stopMirror(); } },
  );

  if (config().autoStart) void startMirror();
}

function deactivate() {
  return stopMirror();
}

module.exports = { activate, deactivate, __test: { Mirror } };
