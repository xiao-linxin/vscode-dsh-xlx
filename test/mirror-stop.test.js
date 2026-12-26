'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const Module = require('node:module');
const { once } = require('node:events');

// extension.js requires the vscode API at load time. Stub only that module so
// the exported Mirror class can be exercised without a VS Code host.
const load = Module._load;
let extension;
try {
  Module._load = function loadWithVscodeStub(request, parent, isMain) {
    if (request === 'vscode') return {};
    return load.call(this, request, parent, isMain);
  };
  extension = require('../extension.js');
} finally {
  Module._load = load;
}
const { Mirror } = extension.__test;

function listen(server) {
  return new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once('error', onError);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', onError);
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

async function reservePort() {
  const server = net.createServer();
  const port = await listen(server);
  await close(server);
  return port;
}

test('Mirror.stop destroys a live upgraded tunnel and resolves', async (t) => {
  const upstreamSockets = new Set();
  const upstream = net.createServer((socket) => {
    upstreamSockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => upstreamSockets.delete(socket));
    socket.once('data', () => {
      socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    });
  });
  const upstreamPort = await listen(upstream);
  const listenPort = await reservePort();
  const mirror = new Mirror(upstreamPort, listenPort, 'dsh-auth-test=test');
  let client;

  t.after(async () => {
    client?.destroy();
    for (const socket of upstreamSockets) socket.destroy();
    if (upstream.listening) await close(upstream);
  });

  await mirror.start();
  client = net.connect({ host: '127.0.0.1', port: listenPort });
  client.on('error', () => {});
  await once(client, 'connect');
  const response = once(client, 'data');
  client.write([
    'GET /ws HTTP/1.1',
    `Host: 127.0.0.1:${listenPort}`,
    'Connection: Upgrade',
    'Upgrade: websocket',
    '',
    '',
  ].join('\r\n'));
  const [chunk] = await response;
  assert.match(chunk.toString('latin1'), /^HTTP\/1\.1 101 /);

  let timer;
  try {
    const outcome = await Promise.race([
      mirror.stop().then(() => 'stopped'),
      new Promise((resolve) => { timer = setTimeout(() => resolve('timeout'), 1500); }),
    ]);
    assert.equal(outcome, 'stopped');
  } finally {
    clearTimeout(timer);
  }

  if (!client.destroyed) await once(client, 'close', { signal: AbortSignal.timeout(1000) });
  assert.equal(client.destroyed, true);
  assert.equal(await mirror.stop().then(() => true), true);
});
