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
 *  - 查询线上 release 失败（离线、超时）：只警告“可能已过期”，不阻止启动。
 *  - 设置环境变量 SDE_INDEX_NO_REFRESH=1 可以跳过过期检查（只检查文件是否齐全）。
 * 网络不可用时重新生成失败也只警告，不阻止启动（页面里会有明确的错误提示）。
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const REQUIRED = [
  'index.json',
  'types-search.json',
  'systems-search.json',
  'fitting-index.json',
  'type-relations.json',
  'type-flags.json',
  'system-planets.json',
  'lists.json',
  'rigs.json',
  'gates.json',
  'system-positions.json',
  'npc-null-systems.json',
  'system-positions-2d.json',
  'map-universe.json',
  'wormholes.json',
  'starbases.json',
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
  const result = spawnSync(process.execPath, [path.join('scripts', 'build-sde-index.mjs')], {
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    console.warn('[ensure:sde] sde:index failed (offline?). Run `npm run sde:index` when online.');
  }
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

/** 突变质体表（深渊装备编辑用）；测试用的固定索引没有这张表，所以只在允许刷新时检查 */
const hasMutaplasmids = () =>
  Boolean(JSON.parse(fs.readFileSync(path.join(dir, 'fitting-index.json'), 'utf8')).mutaplasmids);

/** 建筑服务模块的槽位代码；同样只在允许刷新时检查 */
const hasServiceSlots = () =>
  JSON.parse(fs.readFileSync(path.join(dir, 'fitting-index.json'), 'utf8')).types.some(
    (row) => row[5] === 6,
  );

/** 星系内地图要的反查表；测试用的固定索引没有这个文件，所以只在允许刷新时检查 */
const hasEffectSuns = () =>
  Boolean(JSON.parse(fs.readFileSync(path.join(dir, 'map-universe.json'), 'utf8')).effectSuns);

if (missing.length > 0) {
  rebuild(`missing ${missing.join(', ')}`);
} else if (searchFormatOutdated()) {
  rebuild('types-search.json has an older row format');
} else if (fittingFormatOutdated()) {
  rebuild('fitting-index.json has an older row format');
} else if (process.env.SDE_INDEX_NO_REFRESH !== '1' && !hasMutaplasmids()) {
  rebuild('fitting-index.json has no mutaplasmid table');
} else if (process.env.SDE_INDEX_NO_REFRESH !== '1' && !hasServiceSlots()) {
  rebuild('fitting-index.json has no service slot codes');
} else if (process.env.SDE_INDEX_NO_REFRESH !== '1' && !hasEffectSuns()) {
  rebuild('map-universe.json has no effect sun table');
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
