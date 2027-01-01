// 常驻进程（不能退出：compose up --wait 会把退出判成失败）。
// 环境变量：DAILY_CHECK_TIME（旧名 ICONS_CHECK_TIME）、SDE_DATA_DIR（默认 /data）、SDE_BASE（默认官方站）。
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  currentDir,
  dailyMinute,
  fetchLatestRelease,
  generatorVersion,
  healthy,
  runForever,
  runGenerator,
  runPacker,
} from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const volume = process.env.SDE_DATA_DIR || '/data';
const base = (process.env.SDE_BASE || 'https://sde.evetech.net').replace(/\/+$/, '');
const script = path.join(here, 'scripts', 'build-sde-index.mjs');
const packer = path.join(here, 'pack-models.mjs');

if (process.argv.includes('--healthcheck')) {
  process.exit(healthy(volume, Date.now()) ? 0 : 1);
}

const log = (message) => console.log(`[sde-index] ${new Date().toISOString()} ${message}`);
const minute = dailyMinute(process.env);
log(`daily check at ${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')} UTC`);

const ctx = {
  volume,
  generator: generatorVersion(script),
  now: () => Math.floor(Date.now() / 1000),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log,
  latest: () => fetchLatestRelease(base),
  run: ({ outDir }) => runGenerator({ script, base, outDir, previousDir: currentDir(volume) }),
  pack: ({ outDir }) => runPacker({ script: packer, outDir, indexDir: path.join(volume, 'current') }),
};

for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0));
await runForever(ctx, minute);
