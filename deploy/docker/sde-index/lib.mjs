// SDE 索引生成容器的逻辑：每天在统一的维护时间检查 SDE 版本，有新版本才生成，先写临时目录再原子切换。
// 不依赖任何第三方包；时间、睡眠、子进程都可以注入（测试用）。
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const FILES = [
  'index.json',
  'types-search.json',
  'types-unpublished.json',
  'systems-search.json',
  'gates.json',
  'gate-positions.json',
  'system-positions.json',
  'system-planets.json',
  'fitting-index.json',
  'type-relations.json',
  'type-flags.json',
  'lists.json',
  'rigs.json',
  'npc-null-systems.json',
  'system-positions-2d.json',
  'map-universe.json',
  'map-character.json',
  'map-landmarks.json',
  'region-descriptions.json',
  'map-ore.json',
  'belt-ores.json',
  'wormholes.json',
  'wormhole-skies.json',
  'wormhole-views-space.json',
  'wormhole-views-empire.json',
  'wormhole-views-null.json',
  'starbases.json',
  'npc-names.json',
  'type-variations.json',
  'model-types.json',
  'model-recipes.json',
  'agents.json',
  'agent-names-en.json',
  'agent-names-zh.json',
  'agent-names-ja.json',
  'agent-names-ko.json',
  'epic-arcs.json',
  'mission-rewards.json',
  'dungeons.json',
  'dungeon-npcs.json',
  'dungeon-drops.json',
  // 和 scripts/dungeons.mjs 的 ROOM_FILES 一样；镜像里这个文件不在 scripts 旁边，不能引用
  ...Array.from({ length: 32 }, (_, i) => `dungeon-rooms-${i}.json`),
];
export const DEFAULT_MINUTE = 11 * 60 + 15;
export const RETRY_WAIT_MS = 30 * 60 * 1000;
export const GENERATE_RETRIES = 3; // 失败后最多再试 3 次
export const WAIT_FOR_RELEASE_MS = 3 * 60 * 60 * 1000; // 到点时 release 没变：最多再等 3 小时
export const HEALTHY_WITHIN_MS = 36 * 60 * 60 * 1000;

/** `HH:MM` → 距 0 点的分钟数；无效返回 undefined。 */
export const parseClock = (value) => {
  const match = /^\s*(\d{1,2})\s*:\s*(\d{1,2})\s*$/.exec(value ?? '');
  if (!match) return undefined;
  const [hour, minute] = [Number(match[1]), Number(match[2])];
  return hour < 24 && minute < 60 ? hour * 60 + minute : undefined;
};

/** 和后端相同的取值顺序：DAILY_CHECK_TIME → ICONS_CHECK_TIME（旧名）→ 11:15。 */
export const dailyMinute = (env) =>
  parseClock(env.DAILY_CHECK_TIME) ?? parseClock(env.ICONS_CHECK_TIME) ?? DEFAULT_MINUTE;

/** 距离下一个“每天 minute 分钟（UTC）”还有多少秒；正好在点上时算下一天。 */
export const secondsUntil = (nowUnix, minuteOfDay) => {
  const day = 86_400;
  const target = minuteOfDay * 60;
  const today = nowUnix % day;
  return target > today ? target - today : day - today + target;
};

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
};

/** 写临时文件再 rename，读的人看不到写了一半的文件。 */
export const writeJsonAtomic = (file, value) => {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
};

export const currentDir = (volume) => path.join(volume, 'current', 'sde');
export const statusFile = (volume) => path.join(currentDir(volume), 'status.json');
export const readStatus = (volume) => readJson(statusFile(volume));

/** 向 SDE 站问最新的 release；失败抛错。 */
export const fetchLatestRelease = async (base, tenant = 'tranquility', fetchImpl = fetch) => {
  const response = await fetchImpl(`${base}/${tenant}/latest/`, {
    headers: { 'user-agent': 'eve-multitool-sde-index' },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`latest: HTTP ${response.status}`);
  const info = await response.json();
  if (!info?.release) throw new Error('latest: no release field');
  return String(info.release);
};

/**
 * 生成脚本的版本：脚本和它引用的本地模块内容的哈希。脚本变了（索引多了表或列），
 * 同一个 SDE release 也要重新生成。换行符不计入，不同系统检出的结果一样。
 */
export const generatorVersion = (script) => {
  const seen = new Set();
  const hash = createHash('sha256');
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    hash.update(`${path.basename(file)}\n${source}\n`);
    if (file.endsWith('.json')) return;
    // 读的 JSON（new URL('….json', import.meta.url)）变了也要重新生成
    for (const match of source.matchAll(/(?:from\s+|new URL\()'(\.{1,2}\/[^']+\.m?js(?:on)?)'/g)) {
      visit(path.resolve(path.dirname(file), match[1]));
    }
  };
  visit(path.resolve(script));
  return hash.digest('hex').slice(0, 16);
};

/** 用真正的生成脚本生成；退出码非 0 抛错。 */
export const runGenerator = ({ script, base, outDir, previousDir = '' }) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], {
      env: { ...process.env, SDE_BASE: base, SDE_OUT_DIR: outDir, SDE_PREVIOUS_DIR: previousDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let tail = '';
    const keep = (chunk) => {
      tail = (tail + chunk).slice(-2000);
      process.stdout.write(chunk);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`generator exited with ${code}: ${tail.trim().split('\n').pop()}`)),
    );
  });

/** 解码最大的两个模型要 1.9 GB；比 compose 里的 mem_limit 小一些，超了是脚本自己失败，不是整个容器被杀 */
const PACK_MEMORY_MB = 2560;

/** 用子进程打包地图模型；退出码非 0 抛错。 */
export const runPacker = ({ script, outDir, indexDir }) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [`--max-old-space-size=${PACK_MEMORY_MB}`, script], {
      env: { ...process.env, MAP_MODELS_DIR: outDir, SDE_INDEX_DIR: indexDir },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`exited with ${code}`)),
    );
  });

/**
 * 检查系内地图和副本地图的模型，客户端或副本更新过的才重新打包，输出到 `<卷>/models`。
 * 失败只记日志：原来的那份不动，不影响索引的状态、重试和健康检查，第二天再试。
 */
export const packModels = async (ctx) => {
  if (!ctx.pack) return;
  try {
    await ctx.pack({ outDir: path.join(ctx.volume, 'models') });
  } catch (error) {
    ctx.log(`map models failed: ${error.message}`);
  }
};

/** 检查输出目录：FILES 里的文件都在、能解析、release 字段一致。 */
export const validate = (dir, release) => {
  for (const name of FILES) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) throw new Error(`missing ${name}`);
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new Error(`${name} is not valid JSON: ${error.message}`);
    }
    if (data && typeof data === 'object' && 'release' in data && String(data.release) !== release) {
      throw new Error(`${name} has release ${data.release}, expected ${release}`);
    }
  }
};

const rmrf = (target) => fs.rmSync(target, { recursive: true, force: true });

/** 只留 keep 里的（当前和上一份），其余的发布目录删掉。 */
export const prune = (volume, keep) => {
  const releases = path.join(volume, 'releases');
  if (!fs.existsSync(releases)) return;
  for (const name of fs.readdirSync(releases)) {
    if (!keep.includes(name)) rmrf(path.join(releases, name));
  }
};

const currentTarget = (volume) => {
  try {
    return path.basename(fs.readlinkSync(path.join(volume, 'current')));
  } catch {
    return undefined;
  }
};

/**
 * 生成并切换：写到 releases/<id>/sde，检查通过后把 current 原子地指过去。
 * 失败：删掉这次的目录，current 不动，抛错。
 */
export const generateAndSwitch = async (ctx, release) => {
  const { volume, now } = ctx;
  const stamp = new Date(now() * 1000).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const id = `${release}-${stamp}`;
  const idDir = path.join(volume, 'releases', id);
  const outDir = path.join(idDir, 'sde');
  fs.mkdirSync(outDir, { recursive: true });
  try {
    await ctx.run({ outDir, release });
    validate(outDir, release);
    const iso = new Date(now() * 1000).toISOString();
    writeJsonAtomic(path.join(outDir, 'status.json'), {
      release,
      generator: ctx.generator,
      generatedAt: iso,
      lastCheckedAt: iso,
      lastError: null,
    });
    const tmp = path.join(volume, 'current.tmp');
    rmrf(tmp);
    fs.symlinkSync(path.join('releases', id), tmp, 'dir');
    fs.renameSync(tmp, path.join(volume, 'current'));
  } catch (error) {
    rmrf(idDir);
    throw error;
  }
  prune(volume, [id, ...(ctx.previous ?? [])].filter(Boolean));
  return id;
};

/** 记录一次成功的检查（release 没变也算）和最近的错误。 */
export const recordCheck = (ctx, { error } = {}) => {
  const status = readStatus(ctx.volume);
  if (!status) return;
  const iso = new Date(ctx.now() * 1000).toISOString();
  writeJsonAtomic(statusFile(ctx.volume), {
    ...status,
    ...(error ? { lastError: String(error) } : { lastCheckedAt: iso, lastError: null }),
  });
};

/**
 * 一次检查：release 或生成脚本变了（或还没有 current）就生成。返回 `unchanged`、`generated` 或抛错。
 */
export const checkOnce = async (ctx) => {
  const latest = await ctx.latest();
  const status = readStatus(ctx.volume);
  // 新版本的生成器多出文件（例如 rigs.json）时，旧的 current 不齐，即使 release 没变也要重新生成
  const complete = FILES.every((name) => fs.existsSync(path.join(currentDir(ctx.volume), name)));
  // 上次没取到客户端数据，也没有更早的可以沿用：每次检查都再试
  const hasClient = ['map-ore.json', 'dungeons.json', 'wormhole-views-space.json'].every(
    (name) => readJson(path.join(currentDir(ctx.volume), name))?.client !== 0,
  );
  const sameGenerator = status?.generator === ctx.generator;
  if (status && status.release === latest && sameGenerator && currentTarget(ctx.volume) && complete && hasClient) {
    recordCheck(ctx);
    ctx.log(`sde release ${latest} unchanged`);
    return 'unchanged';
  }
  const reason = status && !sameGenerator ? ', generator changed' : '';
  ctx.log(`sde release ${latest} (was ${status?.release ?? 'none'}${reason}): generating`);
  const before = currentTarget(ctx.volume);
  const id = await generateAndSwitch({ ...ctx, previous: before ? [before] : [] }, latest);
  ctx.log(`sde index switched to ${id}`);
  return 'generated';
};

/**
 * 一轮：冷启动时 `waitForNew` 为 false（没变就算了）；每天到点为 true，没变就每 30 分钟再查，最多 3 小时。
 * 出错：30 分钟后重试，最多 3 次，然后等第二天；current 始终不动。
 */
export const cycle = async (ctx, { waitForNew }) => {
  const deadline = ctx.now() * 1000 + WAIT_FOR_RELEASE_MS;
  let failures = 0;
  for (;;) {
    try {
      const result = await checkOnce(ctx);
      if (result === 'generated' || !waitForNew) return result;
      if (ctx.now() * 1000 + RETRY_WAIT_MS > deadline) return 'unchanged';
      await ctx.sleep(RETRY_WAIT_MS);
    } catch (error) {
      ctx.log(`sde check failed: ${error.message}`);
      recordCheck(ctx, { error: error.message });
      failures += 1;
      if (failures > GENERATE_RETRIES) return 'failed';
      await ctx.sleep(RETRY_WAIT_MS);
    }
  }
};

/** 常驻：冷启动一轮，之后每天 `minute` 一轮；每轮完了看一次地图模型。`days` 给测试用，限制天数。 */
export const runForever = async (ctx, minute, days = Infinity) => {
  await cycle(ctx, { waitForNew: false });
  await packModels(ctx);
  for (let day = 0; day < days; day += 1) {
    await ctx.sleep(secondsUntil(ctx.now(), minute) * 1000);
    await cycle(ctx, { waitForNew: true });
    await packModels(ctx);
  }
};

/** 健康检查：上次成功检查在 36 小时内（不看生成时间：SDE 可能几天不变）。 */
export const healthy = (volume, nowMs) => {
  const checked = Date.parse(readStatus(volume)?.lastCheckedAt ?? '');
  return Number.isFinite(checked) && nowMs - checked <= HEALTHY_WITHIN_MS;
};
