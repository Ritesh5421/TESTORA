#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  API_HEALTH_URL,
  API_PORT,
  ROOT,
  STATE_FILE,
  WEB_PORT,
  WEB_URL,
  describePortOwner,
  ensureDatabase,
  findTestoraTreeRoot,
  getApiHealth,
  getListeningPids,
  getProcessSnapshot,
  getWebStatus,
  isLauncherProcess,
  isPortListening,
  isTestoraCommand,
  isWindows,
  killProcessTree,
  log,
  logError,
  sleep,
} from './dev-utils.mjs';

let shuttingDown = false;
let ownsStateFile = false;
let externalApi = false;
let apiHealthFailures = 0;
let watchdogTimer = null;
const managed = { backend: null, frontend: null };
const exitedChildren = new WeakSet();
const forcedRestarts = new WeakSet();
const restartCounts = { backend: 0, frontend: 0 };
const lastStart = { backend: 0, frontend: 0 };
const restartTimers = new Set();

function ownerSummary(owner) {
  if (owner.processes.length === 0) return 'unknown process';
  return owner.processes.map((entry) => `${entry.name || 'process'} pid ${entry.pid}`).join(', ');
}

function writeStateFile() {
  try {
    mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    writeFileSync(
      STATE_FILE,
      JSON.stringify(
        {
          launcherPid: process.pid,
          startedAt: new Date().toISOString(),
          backendPid: managed.backend?.pid ?? null,
          frontendPid: managed.frontend?.pid ?? null,
        },
        null,
        2,
      ),
    );
    ownsStateFile = true;
  } catch {
    // State tracking is best effort and must never stop the dev stack.
  }
}

function clearStateFile() {
  if (!ownsStateFile) return;
  ownsStateFile = false;
  try {
    rmSync(STATE_FILE, { force: true });
  } catch {
    // Ignore cleanup errors.
  }
}

function pipeLines(stream, prefix) {
  if (!stream) return;
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) log(`${prefix} ${line}`);
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) log(`${prefix} ${buffer}`);
  });
}

function stopChild(child) {
  if (!child?.pid) return;
  if (isWindows) {
    killProcessTree(child.pid);
    return;
  }
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      // Child already exited.
    }
  }
}

function scheduleRestart(kind, delay) {
  if (shuttingDown) return;
  const timer = setTimeout(() => {
    restartTimers.delete(timer);
    startManaged(kind);
  }, delay);
  restartTimers.add(timer);
}

function startManaged(kind) {
  if (shuttingDown) return null;
  const isBackend = kind === 'backend';
  const workspace = isBackend ? '@wta/backend' : '@wta/frontend';
  const prefix = isBackend ? '[api]' : '[web]';
  const command = `npm run dev -w ${workspace}`;
  const env = { ...process.env, FORCE_COLOR: '1' };
  const child = isWindows
    ? spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', command], {
        cwd: ROOT,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
    : spawn('npm', ['run', 'dev', '-w', workspace], {
        cwd: ROOT,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      });

  managed[kind] = child;
  lastStart[kind] = Date.now();
  writeStateFile();
  pipeLines(child.stdout, prefix);
  pipeLines(child.stderr, prefix);

  child.on('error', (error) => {
    logError(`[dev] Failed to start ${prefix}: ${error.message}`);
  });

  child.on('exit', (code, signal) => {
    if (exitedChildren.has(child)) return;
    exitedChildren.add(child);
    if (managed[kind] === child) managed[kind] = null;
    if (shuttingDown) return;
    if (forcedRestarts.has(child)) {
      forcedRestarts.delete(child);
      scheduleRestart(kind, 250);
      return;
    }
    const livedMs = Date.now() - lastStart[kind];
    restartCounts[kind] = livedMs > 30_000 ? 1 : restartCounts[kind] + 1;
    const attempt = restartCounts[kind];
    const delay = Math.min(10_000, 1_000 * 2 ** Math.min(attempt - 1, 4));
    logError(
      `[dev] ${prefix} exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'null'}); restarting in ${delay}ms (attempt ${attempt}).`,
    );
    scheduleRestart(kind, delay);
  });

  return child;
}

function forceRestartBackend() {
  const child = managed.backend;
  if (!child) return;
  logError('[dev] API stopped responding. Restarting the backend process...');
  forcedRestarts.add(child);
  stopChild(child);
}

async function watchdogTick() {
  if (shuttingDown) return;
  const health = await getApiHealth(2_000);
  if (shuttingDown) return;
  if (health.ok) {
    apiHealthFailures = 0;
    return;
  }
  if (externalApi) {
    if (!(await isPortListening(API_PORT))) {
      externalApi = false;
      apiHealthFailures = 0;
      logError('[dev] The previously running API stopped; starting a managed backend...');
      startManaged('backend');
    } else {
      logError(
        `[dev] API on port ${API_PORT} is not responding. Run "npm run dev:status" for details.`,
      );
    }
    return;
  }
  if (managed.backend) {
    apiHealthFailures += 1;
    if (apiHealthFailures >= 3) {
      apiHealthFailures = 0;
      forceRestartBackend();
    }
  }
}

async function waitForReady(kind, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (!shuttingDown && Date.now() < deadline) {
    if (kind === 'backend') {
      if ((await getApiHealth()).ok) return true;
    } else if ((await getWebStatus()).ok) {
      return true;
    }
    await sleep(400);
  }
  return false;
}

async function waitForApiRecovery(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const health = await getApiHealth();
    if (health.ok) return health;
    await sleep(500);
  }
  return { ok: false, data: null };
}

async function waitForWebRecovery(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const web = await getWebStatus();
    if (web.ok) return web;
    await sleep(500);
  }
  return { ok: false, kind: 'foreign', status: null };
}

async function stopUnresponsiveTestoraPort(port) {
  const pids = getListeningPids(port);
  if (pids.length === 0) return true;
  const snapshot = getProcessSnapshot();
  const roots = new Set();
  for (const pid of pids) {
    const root = findTestoraTreeRoot(pid, snapshot);
    if (root) roots.add(root.pid);
  }
  if (roots.size === 0) return false;
  for (const root of roots) {
    log(`[dev] Stopping unresponsive Testora process tree pid ${root} on port ${port}...`);
    killProcessTree(root);
  }
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (!(await isPortListening(port))) return true;
    await sleep(300);
  }
  return !(await isPortListening(port));
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (watchdogTimer) clearInterval(watchdogTimer);
  for (const timer of restartTimers) clearTimeout(timer);
  restartTimers.clear();
  for (const kind of ['backend', 'frontend']) {
    const child = managed[kind];
    if (child) stopChild(child);
  }
  clearStateFile();
  setTimeout(() => process.exit(exitCode), 600);
}

function findActiveLauncher() {
  if (!existsSync(STATE_FILE)) return null;
  let state = null;
  try {
    state = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return null;
  }
  if (!state || !Number.isInteger(state.launcherPid) || state.launcherPid <= 0) return null;
  if (state.launcherPid === process.pid) return null;
  try {
    process.kill(state.launcherPid, 0);
  } catch (error) {
    if (error?.code !== 'EPERM') return null;
  }
  const snapshot = getProcessSnapshot();
  const launcher = snapshot.find((entry) => entry.pid === state.launcherPid);
  if (launcher && isLauncherProcess(launcher)) return state;
  return null;
}

async function inspectApi() {
  const health = await getApiHealth();
  if (health.ok) return { kind: 'healthy', health };
  if (!(await isPortListening(API_PORT))) return { kind: 'down' };
  const owner = await describePortOwner(API_PORT);
  const testoraOwner = owner.processes.some((entry) => isTestoraCommand(entry));
  if (!testoraOwner) return { kind: 'foreign', owner };
  log(`[dev] Port ${API_PORT} is in use by a Testora process; waiting for it to become healthy...`);
  const recovered = await waitForApiRecovery(15_000);
  if (recovered.ok) return { kind: 'healthy', health: recovered };
  logError('[dev] The existing Testora API is not responding; replacing it...');
  const stopped = await stopUnresponsiveTestoraPort(API_PORT);
  if (!stopped) return { kind: 'stuck', owner };
  return { kind: 'down' };
}

async function main() {
  log('[dev] Checking Testora services...');

  const activeLauncher = findActiveLauncher();
  if (activeLauncher) {
    log(
      `[dev] Another Testora launcher is already running (pid ${activeLauncher.launcherPid}); waiting for its services...`,
    );
    const [activeApi, activeWeb] = await Promise.all([
      waitForApiRecovery(20_000),
      waitForWebRecovery(10_000),
    ]);
    if (activeApi.ok && activeWeb.ok) {
      log(`[dev] Testora is already running at ${WEB_URL} (no duplicate servers started).`);
      process.exit(0);
    }
    logError(
      `[dev] A Testora launcher is already running (pid ${activeLauncher.launcherPid}) but its services are not both healthy.`,
    );
    logError(
      '[dev] Run "npm run dev:status" to inspect, or "npm run dev:stop" then "npm run dev".',
    );
    process.exit(1);
  }

  let web = await getWebStatus();
  let api = await getApiHealth();

  if (!api.ok && web.ok && !(await isPortListening(API_PORT))) {
    log(
      '[dev] The Testora frontend is running but the API is not listening; waiting up to 10s for an existing backend to restart...',
    );
    api = await waitForApiRecovery(10_000);
  }

  let apiState = api.ok ? { kind: 'healthy', health: api } : await inspectApi();
  if (apiState.kind === 'foreign') {
    logError(
      `[dev] Port ${API_PORT} is already in use by something that is not Testora (${ownerSummary(apiState.owner)}).`,
    );
    logError('[dev] Close that process or change its port, then run "npm run dev" again.');
    process.exit(1);
  }
  if (apiState.kind === 'stuck') {
    logError(
      `[dev] Could not stop the unresponsive process on port ${API_PORT}. Run "npm run dev:stop" and try again.`,
    );
    process.exit(1);
  }

  if (!web.ok && (await isPortListening(WEB_PORT))) {
    const owner = await describePortOwner(WEB_PORT);
    const testoraOwner = owner.processes.some((entry) => isTestoraCommand(entry));
    if (!testoraOwner) {
      logError(
        `[dev] Port ${WEB_PORT} is already in use by another application (${ownerSummary(owner)}).`,
      );
      logError(
        '[dev] Testora refuses to share this port because its API proxy and CORS origin are fixed to 5173.',
      );
      logError('[dev] Stop that process, then run "npm run dev" again.');
      process.exit(1);
    }
    log(`[dev] Port ${WEB_PORT} is in use by a Testora process; waiting for the frontend...`);
    web = await waitForWebRecovery(10_000);
    if (!web.ok) {
      logError('[dev] The existing Testora frontend is not responding; replacing it...');
      const stopped = await stopUnresponsiveTestoraPort(WEB_PORT);
      if (!stopped) {
        logError(
          `[dev] Could not stop the unresponsive process on port ${WEB_PORT}. Run "npm run dev:stop" and try again.`,
        );
        process.exit(1);
      }
      web = { ok: false, kind: 'none', status: null };
    }
  }

  let apiHealthy = apiState.kind === 'healthy';

  if (apiHealthy && web.ok) {
    log(`[dev] Testora is already running at ${WEB_URL} (no duplicate servers started).`);
    process.exit(0);
  }

  writeStateFile();

  if (!apiHealthy) {
    const databaseReady = await ensureDatabase();
    if (!databaseReady) {
      clearStateFile();
      process.exit(1);
    }
    const lateApi = await getApiHealth();
    if (lateApi.ok) {
      apiHealthy = true;
    } else if (await isPortListening(API_PORT)) {
      apiState = await inspectApi();
      if (apiState.kind === 'healthy') {
        apiHealthy = true;
      } else if (apiState.kind === 'foreign') {
        logError(
          `[dev] Port ${API_PORT} is already in use by something that is not Testora (${ownerSummary(apiState.owner)}).`,
        );
        clearStateFile();
        process.exit(1);
      } else if (apiState.kind === 'stuck') {
        logError(
          `[dev] Could not stop the unresponsive process on port ${API_PORT}. Run "npm run dev:stop" and try again.`,
        );
        clearStateFile();
        process.exit(1);
      }
    }
  }

  if (apiHealthy && web.ok) {
    clearStateFile();
    log(`[dev] Testora is already running at ${WEB_URL} (no duplicate servers started).`);
    process.exit(0);
  }

  if (apiHealthy) {
    externalApi = true;
    log(`[dev] Reusing the healthy Testora API already running on port ${API_PORT}.`);
  }
  if (web.ok) {
    log(`[dev] Reusing the Testora frontend already running on port ${WEB_PORT}.`);
  }

  if (!apiHealthy) {
    log('[dev] Starting API...');
    startManaged('backend');
  }

  if (!web.ok) {
    log('[dev] Starting web dashboard...');
    startManaged('frontend');
  }

  const waits = [];
  if (!apiHealthy) waits.push(waitForReady('backend', 60_000));
  if (!web.ok) waits.push(waitForReady('frontend', 60_000));
  const ready = (await Promise.all(waits)).every(Boolean);

  if (shuttingDown) return;

  if (!ready) {
    logError('[dev] Testora did not become ready within 60 seconds.');
    if (managed.backend) logError('[dev] Check the [api] logs above for startup errors.');
    if (managed.frontend) logError('[dev] Check the [web] logs above for startup errors.');
    shutdown(1);
    return;
  }

  writeStateFile();
  watchdogTimer = setInterval(() => {
    void watchdogTick();
  }, 3_000);

  log('');
  log(`[dev] Testora is ready: ${WEB_URL}`);
  log(`[dev] API health: ${API_HEALTH_URL}`);
  if (managed.backend) {
    log('[dev] The backend is supervised and will restart automatically if it crashes.');
  } else if (externalApi) {
    log('[dev] The API was already running outside this launcher and is not supervised here.');
  }
  log('[dev] Press Ctrl+C to stop.');
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
process.on('SIGHUP', () => shutdown(0));
process.on('exit', () => clearStateFile());

main().catch((error) => {
  logError(`[dev] Fatal launcher error: ${error instanceof Error ? error.stack : String(error)}`);
  shutdown(1);
});
