#!/usr/bin/env node
/**
 * PM-owned deterministic fixture website used for integration and E2E tests.
 * Run with: npm run fixture:serve
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), 'site');
const port = Number(process.env.FIXTURE_PORT ?? 5_050);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function send(res, status, body, type = 'text/html; charset=utf-8', headers = {}) {
  res.writeHead(status, { 'Content-Type': type, ...headers });
  res.end(body);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? `127.0.0.1:${port}`}`);

  if (url.pathname === '/redirect' || url.pathname === '/redirect-chain-1') {
    const target = url.pathname === '/redirect-chain-1' ? '/redirect-chain-2' : '/about';
    send(res, 302, '', 'text/plain', { Location: target });
    return;
  }
  if (url.pathname === '/redirect-chain-2') {
    send(res, 302, '', 'text/plain', { Location: '/about' });
    return;
  }
  if (url.pathname === '/redirect-loop-a') {
    send(res, 302, '', 'text/plain', { Location: '/redirect-loop-b' });
    return;
  }
  if (url.pathname === '/redirect-loop-b') {
    send(res, 302, '', 'text/plain', { Location: '/redirect-loop-a' });
    return;
  }
  if (url.pathname === '/slow') {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 8_000));
    send(res, 200, '<!doctype html><title>Slow</title><h1>Slow page</h1>');
    return;
  }
  if (url.pathname === '/private') {
    send(
      res,
      200,
      '<!doctype html><html lang="en"><head><title>Private</title></head><body><h1>Private</h1></body></html>',
    );
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    send(res, 400, 'Bad request', 'text/plain');
    return;
  }

  if (pathname === '/') pathname = '/index.html';
  const filePath = normalize(join(root, pathname));
  if (!filePath.startsWith(root) || pathname.includes('..')) {
    send(res, 403, 'Forbidden', 'text/plain');
    return;
  }

  try {
    const file = await readFile(filePath);
    send(res, 200, file, MIME[extname(filePath)] ?? 'application/octet-stream');
  } catch {
    send(
      res,
      404,
      '<!doctype html><html lang="en"><head><title>Not found</title></head><body><h1>404 — Not found</h1></body></html>',
    );
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Fixture site: http://127.0.0.1:${port}`);
});
