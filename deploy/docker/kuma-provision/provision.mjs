// Applies monitors.json to Uptime Kuma. Safe to run on every deploy:
// missing monitors are created, changed ones updated, anything else (added by hand) is left alone.
// First run on an empty Kuma also creates the admin account from KUMA_ADMIN_USER / KUMA_ADMIN_PASSWORD.
// Env: KUMA_URL, KUMA_ADMIN_USER, KUMA_ADMIN_PASSWORD, plus whatever ${VAR} the config uses (ADMIN_TOKEN, PUBLIC_URL, ADMIN_URL).
// PUBLIC_URL defaults to https://api.<APP_BASE_DOMAIN> when unset.
// Flags: --dry-run  print the plan without connecting to Kuma's data (needs no credentials).
import { readFileSync } from 'node:fs';
import { io } from 'socket.io-client';
import { withPublicUrl, plan, defaultNotificationIds, mergeNotifications, buildStatusPage } from './lib.mjs';

const KUMA_URL = process.env.KUMA_URL || 'http://uptime-kuma:3001';
const user = process.env.KUMA_ADMIN_USER;
const password = process.env.KUMA_ADMIN_PASSWORD;
const env = withPublicUrl(process.env, (message) => console.warn(message));
const config = JSON.parse(readFileSync(new URL('./monitors.json', import.meta.url), 'utf8'));

if (process.argv.includes('--dry-run')) {
  for (const step of plan(config.monitors, new Map(), env, config.defaults)) {
    console.log(`${step.action}: ${step.name}${step.reason ? ` (${step.reason})` : ''}`);
  }
  process.exit(0);
}
if (!user || !password) {
  console.log('KUMA_ADMIN_USER / KUMA_ADMIN_PASSWORD not set, skipping monitor provisioning');
  setInterval(() => {}, 3600000);
  await new Promise(() => {});
}

const emit = (socket, event, ...args) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${event} timed out`)), 30000);
    socket.emit(event, ...args, (response) => {
      clearTimeout(timer);
      resolve(response);
    });
  });

// Kuma may still be starting (or running its own database setup): retry the connection for a few minutes.
async function connect() {
  for (let attempt = 1; attempt <= 60; attempt += 1) {
    const socket = io(KUMA_URL, { transports: ['websocket'], reconnection: false });
    try {
      await new Promise((resolve, reject) => {
        socket.once('connect', resolve);
        socket.once('connect_error', reject);
      });
      return socket;
    } catch (error) {
      socket.close();
      if (attempt === 60) throw new Error(`cannot reach ${KUMA_URL}: ${error.message}`);
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}

async function apply() {
  const socket = await connect();
  let monitorList = null;
  let notifications = [];
  socket.on('monitorList', (list) => (monitorList = list));
  socket.on('notificationList', (list) => (notifications = list));

  if (await emit(socket, 'needSetup')) {
    const created = await emit(socket, 'setup', user, password);
    if (!created.ok) {
      console.error(`creating the admin account failed: ${created.msg}`);
      socket.close();
    return false;
    }
    console.log('created the admin account');
  }
  const login = await emit(socket, 'login', { username: user, password, token: '' });
  if (!login.ok) {
    console.error(`login failed: ${login.msg}${login.tokenRequired ? ' (two-factor is on; provisioning needs an account without it)' : ''}`);
    socket.close();
    return false;
  }
  for (let waited = 0; monitorList === null && waited < 100; waited += 1) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (monitorList === null) {
    console.error('did not receive the monitor list');
    socket.close();
    return false;
  }

  const existing = new Map(Object.values(monitorList).map((monitor) => [monitor.name, monitor]));
  const defaults = defaultNotificationIds(notifications);
  let failed = false;
  const ids = new Map([...existing].map(([name, monitor]) => [name, monitor.id]));
  for (const step of plan(config.monitors, existing, env, config.defaults)) {
    try {
      if (step.action === 'skip') {
        console.warn(`skipped ${step.name} (${step.reason})`);
      } else if (step.action === 'create') {
        const response = await emit(socket, 'add', { ...step.payload, notificationIDList: defaults });
        if (!response.ok) throw new Error(response.msg);
        ids.set(step.name, response.monitorID);
        console.log(`created ${step.name}`);
      } else {
        const attached = mergeNotifications(step.found.notificationIDList, defaults);
        const notifyChanged = JSON.stringify(attached) !== JSON.stringify(step.found.notificationIDList ?? {});
        if (step.action === 'update' || notifyChanged) {
          const response = await emit(socket, 'editMonitor', { ...step.found, ...step.payload, id: step.found.id, notificationIDList: attached });
          if (!response.ok) throw new Error(response.msg);
          console.log(`updated ${step.name}${step.keys ? ` (${step.keys.join(', ')})` : ' (notifications)'}`);
        } else {
          console.log(`up to date ${step.name}`);
        }
      }
    } catch (error) {
      failed = true;
      console.error(`failed ${step.name}: ${error.message}`);
    }
  }
  for (const def of config.statusPages ?? []) {
    try {
      const page = buildStatusPage(def, ids);
      const got = await emit(socket, 'getStatusPage', def.slug);
      if (!got.ok) {
        const added = await emit(socket, 'addStatusPage', def.title, def.slug);
        if (!added.ok) throw new Error(added.msg);
      }
      const saved = await emit(socket, 'saveStatusPage', page.slug, page.config, page.config.icon, page.publicGroupList);
      if (!saved.ok) throw new Error(saved.msg);
      console.log(`status page ${def.slug} applied`);
    } catch (error) {
      failed = true;
      console.error(`failed status page ${def.slug}: ${error.message}`);
    }
  }
  socket.close();
  return !failed;

}

// Stays running on purpose: a service that exits makes `docker compose up --wait` (Unraid's Compose Manager) fail the whole stack.
// It applies the config now, again every hour (so a Kuma that lost its data is repaired), and retries after 5 minutes when something failed.
for (;;) {
  let ok = false;
  try {
    ok = await apply();
  } catch (error) {
    console.error(`provisioning failed: ${error.message}`);
  }
  await new Promise((resolve) => setTimeout(resolve, ok ? 3600000 : 300000));
}
