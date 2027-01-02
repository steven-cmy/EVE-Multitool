#!/usr/bin/env node
/**
 * 开发 / 构建前检查 public/sde 下的索引文件是否齐全且是最新 SDE release，缺了或过期就运行 sde:index 生成。
 *
 * 为什么需要：这些文件不提交到仓库。拉取新代码后如果没重新生成，开发服务器对缺失的文件会返回 HTML，
 * 页面上就是 "JSON.parse: unexpected character"，或者标签悄悄不显示；
 * 索引过期（SDE 每天发布新 release，物品 / 清单变了）则是列表里缺新物品，却没有任何报错。
 *
 * 策略：
 *  - 文件缺失：运行 sde:index。
 *  - 本地索引的 release 和线上最新 release 不同：运行 sde:index 刷新。
 *  - 生成脚本改过（public/sde/.generator 里的哈希不一致）：运行 sde:index。开发服务器运行期间由
 *    sde-index-plugin.mjs 做同样的检查。
 *  - 查询线上 release 失败（离线、超时）：只警告“可能已过期”，不阻止启动。
 *  - 设置环境变量 SDE_INDEX_NO_REFRESH=1 可以跳过过期检查（只检查文件是否齐全）。
 *  - `--force`（npm run sde:index）：不检查，直接重新生成；失败时退出码是 1。
 * 网络不可用时重新生成失败也只警告，不阻止启动（页面里会有明确的错误提示）。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOM_FILES } from './dungeons.mjs';
import { generatorHash, generatorOutdated, writeGeneratorStamp } from './sdeGenerator.mjs';

const REQUIRED = [
  'index.json',
  'types-search.json',
  'types-unpublished.json',
  'systems-search.json',
  'fitting-index.json',
  'type-relations.json',
  'type-flags.json',
  'system-planets.json',
  'lists.json',
  'rigs.json',
  'gates.json',
  'gate-positions.json',
  'system-positions.json',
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
  ...ROOM_FILES,
];

const LATEST_URL = 'https://sde.evetech.net/tranquility/latest/';
const CHECK_TIMEOUT_MS = 8000;

const dir = path.join(process.cwd(), 'public', 'sde');
const missing = REQUIRED.filter((file) => !fs.existsSync(path.join(dir, file)));

const localRelease = () => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).release;
  } catch {
    return undefined;
  }
};

async function latestRelease() {
  try {
    const response = await fetch(LATEST_URL, { signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    if (!response.ok) {
      return undefined;
    }
    const release = (await response.json())?.release;
    return typeof release === 'string' ? release : undefined;
  } catch {
    return undefined;
  }
}

function rebuild(reason) {
  console.log(`[ensure:sde] ${reason}; running sde:index`);
  const hash = generatorHash();
  const result = spawnSync(process.execPath, [path.join('scripts', 'build-sde-index.mjs')], {
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    console.warn('[ensure:sde] sde:index failed (offline?). Run `npm run sde:index` when online.');
    return false;
  }
  writeGeneratorStamp(dir, hash);
  return true;
}

/** 搜索索引每行要有 8 列（含体积、元组别）；旧格式的索引同一个 release 下也要重新生成 */
const searchFormatOutdated = () => {
  try {
    const index = JSON.parse(fs.readFileSync(path.join(dir, 'types-search.json'), 'utf8'));
    return !(Array.isArray(index.types) && index.types.every((row) => row.length >= 8));
  } catch {
    return true;
  }
};

/** 装配索引每行要有 19 列（含旗舰标记） */
const fittingFormatOutdated = () => {
  try {
    const index = JSON.parse(fs.readFileSync(path.join(dir, 'fitting-index.json'), 'utf8'));
    return !(Array.isArray(index.types) && index.types[0]?.length >= 19);
  } catch {
    return true;
  }
};

/** 母星索引要带炮台弹药 */
const starbasesFormatOutdated = () => {
  try {
    return !Array.isArray(
      JSON.parse(fs.readFileSync(path.join(dir, 'starbases.json'), 'utf8')).ammo,
    );
  } catch {
    return true;
  }
};

if (process.argv.includes('--force')) {
  if (!rebuild('forced')) {
    process.exitCode = 1;
  }
} else if (missing.length > 0) {
  rebuild(`missing ${missing.join(', ')}`);
} else if (searchFormatOutdated()) {
  rebuild('types-search.json has an older row format');
} else if (fittingFormatOutdated()) {
  rebuild('fitting-index.json has an older row format');
} else if (starbasesFormatOutdated()) {
  rebuild('starbases.json has an older format');
} else if (process.env.SDE_INDEX_NO_REFRESH !== '1' && generatorOutdated(dir)) {
  rebuild('the index was written by a different version of the generator');
} else if (process.env.SDE_INDEX_NO_REFRESH !== '1') {
  const local = localRelease();
  const latest = await latestRelease();
  if (!latest) {
    console.warn(
      `[ensure:sde] could not check the latest SDE release (offline?); local index is ${local ?? 'unknown'} and may be stale. ` +
        'Run `npm run sde:index` when online.',
    );
  } else if (local !== latest) {
    rebuild(`local index ${local ?? 'unknown'} is older than SDE ${latest}`);
  }
}
