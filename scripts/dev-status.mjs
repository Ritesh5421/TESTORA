#!/usr/bin/env node
import {
  API_PORT,
  WEB_PORT,
  describePortOwner,
  getApiHealth,
  getDockerDbHealth,
  getWebStatus,
  isPortListening,
  log,
} from './dev-utils.mjs';

function describeOwner(owner) {
  if (owner.processes.length === 0) return 'process unknown';
  return owner.processes.map((entry) => `${entry.name || 'process'} pid ${entry.pid}`).join(', ');
}

const api = await getApiHealth();
const web = await getWebStatus();
const db = getDockerDbHealth();

log('Testora dev status');
log(`  PostgreSQL : ${db ?? 'unknown (Docker not running or container missing)'}`);

if (api.ok) {
  const worker = api.data.worker?.enabled ? 'on' : 'off';
  log(
    `  API (${API_PORT})  : healthy v${api.data.version} (database ${api.data.database}, worker ${worker})`,
  );
} else if (await isPortListening(API_PORT)) {
  const owner = await describePortOwner(API_PORT);
  log(`  API (${API_PORT})  : not answering Testora health checks (${describeOwner(owner)})`);
} else {
  log(`  API (${API_PORT})  : not running`);
}

if (web.ok) {
  log(`  Web (${WEB_PORT})  : Testora frontend is responding`);
} else if (web.kind === 'foreign') {
  const owner = await describePortOwner(WEB_PORT);
  log(
    `  Web (${WEB_PORT})  : occupied by a non-Testora service (${describeOwner(owner)}; HTTP ${web.status ?? 'n/a'})`,
  );
} else if (await isPortListening(WEB_PORT)) {
  const owner = await describePortOwner(WEB_PORT);
  log(`  Web (${WEB_PORT})  : port in use (${describeOwner(owner)})`);
} else {
  log(`  Web (${WEB_PORT})  : not running`);
}

const healthy = api.ok && web.ok;
log('');
if (healthy) {
  log('Testora is running at http://localhost:5173');
} else {
  log('Testora is not fully running. Start it with: npm run dev');
  process.exitCode = 1;
}
