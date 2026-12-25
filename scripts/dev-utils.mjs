import { execFileSync, spawnSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const API_PORT = 4_000;
export const WEB_PORT = 5_173;
export const API_HEALTH_URL = `http://127.0.0.1:${API_PORT}/api/v1/health`;
export const WEB_URL = `http://localhost:${WEB_PORT}/`;
export const STATE_FILE = path.join(ROOT, 'logs', 'dev-state.json');
export const isWindows = process.platform === 'win32';

export function log(message) {
  process.stdout.write(`${message}\n`);
}

export function logError(message) {
  process.stderr.write(`${message}\n`);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchWithTimeout(url, timeoutMs = 2_000) {
  try {
    return await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'manual',
    });
  } catch {
    return null;
  }
}

export async function getApiHealth(timeoutMs = 1_500) {
  const response = await fetchWithTimeout(API_HEALTH_URL, timeoutMs);
  if (!response || !response.ok) return { ok: false, data: null };
  let data = null;
  try {
    data = await response.json();
  } catch {
    return { ok: false, data: null };
  }
  if (!data || data.status !== 'ok' || typeof data.database !== 'string') {
    return { ok: false, data: null };
  }
  return { ok: true, data };
}

export async function getWebStatus(timeoutMs = 1_500) {
  const response = await fetchWithTimeout(WEB_URL, timeoutMs);
  if (!response) return { ok: false, kind: 'none', status: null };
  let html = '';
  try {
    html = await response.text();
  } catch {
    html = '';
  }
  if (response.ok && /<title>\s*Testora\s*<\/title>/i.test(html)) {
    return { ok: true, kind: 'testora', status: response.status };
  }
  return { ok: false, kind: 'foreign', status: response.status };
}

function canConnect(port, host) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(500, () => finish(false));
    socket.on('connect', () => finish(true));
    socket.on('error', () => finish(false));
  });
}

export async function isPortListening(port) {
  if (await canConnect(port, '127.0.0.1')) return true;
  return canConnect(port, '::1');
}

function run(command, args, timeout = 10_000) {
  try {
    return execFileSync(command, args, {
      encoding: 'utf8',
      timeout,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    return null;
  }
}

export function getListeningPids(port) {
  const pids = new Set();
  if (isWindows) {
    const output = run('netstat', ['-ano']) ?? '';
    for (const line of output.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 5) continue;
      const [protocol, localAddress, , state, pidText] = parts;
      if (!/^tcp/i.test(protocol)) continue;
      if (state !== 'LISTENING') continue;
      if (!localAddress.endsWith(`:${port}`)) continue;
      const pid = Number(pidText);
      if (Number.isInteger(pid) && pid > 0) pids.add(pid);
    }
    return [...pids];
  }
  const output = run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp']) ?? '';
  for (const line of output.split('\n')) {
    if (!line.startsWith('p')) continue;
    const pid = Number(line.slice(1));
    if (Number.isInteger(pid) && pid > 0) pids.add(pid);
  }
  return [...pids];
}

function normalizeProcess(entry) {
  return {
    pid: Number(entry.ProcessId ?? entry.pid ?? entry.PID),
    ppid: Number(entry.ParentProcessId ?? entry.ppid ?? entry.PPID),
    name: String(entry.Name ?? entry.name ?? entry.comm ?? ''),
    commandLine: String(entry.CommandLine ?? entry.commandLine ?? entry.args ?? ''),
  };
}

export function getProcessSnapshot() {
  if (isWindows) {
    const script =
      'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress';
    const output =
      run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], 20_000) ?? '[]';
    try {
      const parsed = JSON.parse(output);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      return list
        .map(normalizeProcess)
        .filter((entry) => Number.isInteger(entry.pid) && entry.pid > 0);
    } catch {
      return [];
    }
  }
  const output = run('ps', ['-eo', 'pid=,ppid=,comm=,args=']) ?? '';
  const processes = [];
  for (const line of output.split('\n')) {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
    if (!match) continue;
    processes.push({
      pid: Number(match[1]),
      ppid: Number(match[2]),
      name: match[3],
      commandLine: match[4],
    });
  }
  return processes;
}

function isHelperScript(commandLine) {
  const normalized = commandLine.replace(/\\/g, '/').toLowerCase();
  return (
    normalized.includes('scripts/dev.mjs') ||
    normalized.includes('scripts/dev-stop.mjs') ||
    normalized.includes('scripts/dev-status.mjs') ||
    normalized.includes('scripts/dev-utils.mjs')
  );
}

export function isTestoraCommand(processInfo) {
  if (!processInfo) return false;
  const commandLine = (processInfo.commandLine ?? '').toLowerCase();
  if (!commandLine || isHelperScript(commandLine)) return false;
  if (commandLine.includes(ROOT.toLowerCase())) return true;
  return /@wta[\\/](backend|frontend)/.test(commandLine);
}

export function isLauncherProcess(processInfo) {
  if (!processInfo) return false;
  const commandLine = processInfo.commandLine.replace(/\\/g, '/').toLowerCase();
  const name = (processInfo.name || '').toLowerCase();
  return (
    name.includes('node') &&
    commandLine.includes('scripts/dev.mjs') &&
    !commandLine.includes('scripts/dev-stop.mjs')
  );
}

/**
 * Walks up from a process while ancestors still belong to Testora (for example
 * port-owner -> tsx watch -> dotenv-cli -> npm -> cmd) and returns the highest
 * process we are allowed to terminate.
 */
export function findTestoraTreeRoot(pid, snapshot) {
  const byPid = new Map(snapshot.map((entry) => [entry.pid, entry]));
  const start = byPid.get(pid);
  if (!start || !isTestoraCommand(start)) return null;
  let top = start;
  const seen = new Set([start.pid]);
  for (;;) {
    const parent = byPid.get(top.ppid);
    if (!parent || seen.has(parent.pid)) break;
    if (!isTestoraCommand(parent)) break;
    seen.add(parent.pid);
    top = parent;
  }
  return top;
}

export function killProcessTree(pid) {
  if (!pid) return false;
  if (isWindows) {
    const result = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 15_000,
    });
    return result.status === 0;
  }
  try {
    const snapshot = getProcessSnapshot();
    const targets = new Set([pid]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const entry of snapshot) {
        if (targets.has(entry.ppid) && !targets.has(entry.pid)) {
          targets.add(entry.pid);
          changed = true;
        }
      }
    }
    let killed = false;
    for (const target of [...targets].reverse()) {
      try {
        process.kill(target, 'SIGTERM');
        killed = true;
      } catch {
        // Process already exited.
      }
    }
    return killed;
  } catch {
    try {
      process.kill(pid, 'SIGTERM');
      return true;
    } catch {
      return false;
    }
  }
}

export async function describePortOwner(port) {
  const pids = getListeningPids(port);
  if (pids.length === 0) return { pids, processes: [] };
  const snapshot = getProcessSnapshot();
  const byPid = new Map(snapshot.map((entry) => [entry.pid, entry]));
  const processes = pids.map((pid) => byPid.get(pid)).filter((entry) => entry !== undefined);
  return { pids, processes };
}

export function getDockerDbHealth() {
  const output = run('docker', ['inspect', '--format', '{{.State.Health.Status}}', 'wta-postgres']);
  return output === null ? null : output.trim();
}

export async function ensureDatabase() {
  log('[dev] Ensuring PostgreSQL container is running...');
  const result = spawnSync('docker', ['compose', 'up', '-d', 'db'], {
    cwd: ROOT,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error || result.status !== 0) {
    logError(
      '[dev] Could not start PostgreSQL with Docker. Start Docker Desktop, then run: docker compose up -d db',
    );
    return false;
  }
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const health = getDockerDbHealth();
    if (health === 'healthy') {
      log('[dev] PostgreSQL is healthy.');
      return true;
    }
    await sleep(1_000);
  }
  logError('[dev] PostgreSQL did not become healthy within 30 seconds.');
  return false;
}
