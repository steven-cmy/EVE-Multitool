#!/usr/bin/env node
/**
 * 从 CCP 官方 OpenAPI 规范生成 ESI 类型：src/core/esi/schema.d.ts。
 *
 * 规范地址见 https://developers.eveonline.com/blog/changing-specs-from-swagger-to-openapi ，
 * 按 src/core/esi/constants.ts 里的 COMPAT_DATE 取对应版本。生成结果提交进仓库，构建和 CI 不联网。
 *
 * 升级兼容日期：先看 https://esi.evetech.net/meta/changelog ，改 COMPAT_DATE，再运行本脚本。
 *
 * 用法：npm run esi:types
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const OUT = 'src/core/esi/schema.d.ts';

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const date = /COMPAT_DATE = '(\d{4}-\d{2}-\d{2})'/.exec(
  fs.readFileSync('src/core/esi/constants.ts', 'utf8'),
)?.[1];
if (!date) throw new Error('COMPAT_DATE not found');

const response = await fetch('https://esi.evetech.net/meta/openapi.json', {
  headers: {
    'User-Agent': `EVE-Multitool/${version} (+https://github.com/steven-cmy/EVE-Multitool)`,
    'X-Compatibility-Date': date,
  },
});
if (!response.ok) throw new Error(`ESI spec: HTTP ${response.status}`);
const spec = await response.text();
const got = JSON.parse(spec).info.version;
if (got !== date) throw new Error(`ESI spec is ${got}, expected ${date}`);

const { status } = spawnSync(`npx --yes openapi-typescript@7 -o ${OUT}`, {
  input: spec,
  shell: true,
  stdio: ['pipe', 'inherit', 'inherit'],
});
process.exit(status ?? 1);
