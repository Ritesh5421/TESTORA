#!/usr/bin/env node
import { existsSync, readFileSync, rmSync } from 'node:fs';
import {
  API_PORT,
  STATE_FILE,
  WEB_PORT,
  findTestoraTreeRoot,
  getListeningPids,
  getProcessSnapshot,
  isLauncherProcess,
  isTestoraCommand,
  killProcessTree,
  log,
  sleep,
} from './dev-utils.mjs';

function readStateFile() {
  if (!existsSync(STATE_FILE)) return null;
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function getAncestorPids(processInfo, snapshot) {
  const ancestors = new Set([processInfo.pid]);
  const byPid = new Map(snapshot.map((entry) => [entry.pid, entry]));
  let current = byPid.get(processInfo.ppid);
  while (current && !ancestors.has(current.pid)) {
    ancestors.add(current.pid);
    current = byPid.get(current.ppid);
  }
  return ancestors;
}

let snapshot = getProcessSnapshot();
const ownProcess = snapshot.find((entry) => entry.pid === process.pid) ?? {
  pid: process.pid,
  ppid: 0,
};
const protectedPids = getAncestorPids(ownProcess, snapshot);
const stopped = new Set();
let killedAny = false;

const state = readStateFile();
if (state?.launcherPid) {
  const launcher = snapshot.find((entry) => entry.pid === state.launcherPid);
  if (launcher && isLauncherProcess(launcher) && !protectedPids.has(launcher.pid)) {
    if (killProcessTree(launcher.pid)) {
      log(`[dev:stop] Stopped Testora launcher pid ${launcher.pid}`);
      stopped.add(launcher.pid);
      killedAny = true;
    }
    await sleep(400);
    snapshot = getProcessSnapshot();
  }
}

for (const port of [API_PORT, WEB_PORT]) {
  const pids = getListeningPids(port);
  for (const pid of pids) {
    if (stopped.has(pid) || protectedPids.has(pid)) continue;
    const processInfo = snapshot.find((entry) => entry.pid === pid);
    if (!isTestoraCommand(processInfo)) {
      const name = processInfo?.name || 'unknown process';
      log(`[dev:stop] Skipped port ${port}: owned by non-Testora process ${name} (pid ${pid})`);
      continue;
    }
    const root = findTestoraTreeRoot(pid, snapshot);
    if (!root || protectedPids.has(root.pid)) continue;
    if (killProcessTree(root.pid)) {
      log(`[dev:stop] Stopped Testora process tree pid ${root.pid} (port ${port})`);
      stopped.add(root.pid);
      killedAny = true;
    }
  }
}

if (existsSync(STATE_FILE)) {
  try {
    rmSync(STATE_FILE);
  } catch {
    // State file cleanup is best effort.
  }
}

if (!killedAny) {
  log('[dev:stop] No running Testora dev processes were found.');
} else {
  await sleep(400);
  for (const port of [API_PORT, WEB_PORT]) {
    const pids = getListeningPids(port);
    if (pids.length === 0) {
      log(`[dev:stop] Port ${port} is free.`);
    } else {
      const owners = pids
        .map((pid) => snapshot.find((entry) => entry.pid === pid))
        .map((entry) => (entry ? `${entry.name} pid ${entry.pid}` : `pid ${pid}`))
        .join(', ');
      log(`[dev:stop] Port ${port} is still in use by ${owners}.`);
    }
  }
}
