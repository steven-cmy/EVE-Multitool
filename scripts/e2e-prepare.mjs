#!/usr/bin/env node
/**
 * 端到端测试用：把 e2e/fixtures/sde 里的最小 SDE 索引放进 public/sde，让构建和测试不依赖线上 SDE
 * （SDE 每天更新，线上数据变了不能让 CI 变红）。
 * 只在 CI 或设置了 E2E_FIXTURES=1 时覆盖，避免本地误盖掉真实索引。
 */
import fs from 'node:fs';
import path from 'node:path';

if (process.env.CI !== 'true' && process.env.E2E_FIXTURES !== '1') {
  console.log('[e2e:prepare] not in CI and E2E_FIXTURES is not 1, keeping public/sde as it is');
  process.exit(0);
}
const from = path.join(process.cwd(), 'e2e', 'fixtures', 'sde');
const to = path.join(process.cwd(), 'public', 'sde');
fs.rmSync(to, { recursive: true, force: true });
fs.mkdirSync(to, { recursive: true });
for (const file of fs.readdirSync(from)) fs.copyFileSync(path.join(from, file), path.join(to, file));
console.log(`[e2e:prepare] copied ${fs.readdirSync(from).length} fixture files to public/sde`);
