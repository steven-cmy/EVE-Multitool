#!/usr/bin/env node
/**
 * 开发 / 构建前检查 public/sde 下的索引文件是否齐全，缺了就运行 sde:index 生成。
 *
 * 为什么需要：这些文件不提交到仓库。拉取新代码后如果没重新生成，开发服务器对缺失的文件会返回 HTML，
 * 页面上就是 "JSON.parse: unexpected character"，或者标签悄悄不显示。
 * 网络不可用时只警告，不阻止启动（页面里会有明确的错误提示）。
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
];

const dir = path.join(process.cwd(), 'public', 'sde');
const missing = REQUIRED.filter((file) => !fs.existsSync(path.join(dir, file)));

if (missing.length === 0) {
  process.exit(0);
}

console.log(`[ensure:sde] missing ${missing.join(', ')}; running sde:index`);
const result = spawnSync(process.execPath, [path.join('scripts', 'build-sde-index.mjs')], {
  stdio: 'inherit',
});
if (result.status !== 0) {
  console.warn('[ensure:sde] sde:index failed (offline?). Run `npm run sde:index` when online.');
}
