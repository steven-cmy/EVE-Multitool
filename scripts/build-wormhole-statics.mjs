#!/usr/bin/env node
/**
 * 更新 src/modules/wormhole/data/community.json：每个虫洞星系的固定洞，和各虫洞代码会出现在哪些空间。
 *
 * 为什么需要：CCP 不公布这些（SDE 和 ESI 都没有），只有玩家社区的整理结果。
 * 这里用 Tripwire 仓库里公开维护的清单（MIT 许可，见 NOTICE），每次更新都有提交记录：
 *   https://bitbucket.org/daimian/tripwire/src/production/tools/
 *
 * 用法：node scripts/build-wormhole-statics.mjs（需要联网，手动运行；构建和 CI 不会运行它）。
 */
import fs from 'node:fs';
import path from 'node:path';

const REPO = 'https://api.bitbucket.org/2.0/repositories/daimian/tripwire';
const OUT_FILE = path.join(process.cwd(), 'src/modules/wormhole/data/community.json');

const fetchOk = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.json();
};

/** Tripwire 的空间名 → SDE 的 wormholeClassID；认不出的（星系名）返回 undefined */
const NAMED = { 'High-Sec': 7, 'Low-Sec': 8, 'Null-Sec': 9, Thera: 12, Triglavian: 25 };
const classOf = (name) => NAMED[name] ?? (Number(/^Class-(\d+)$/.exec(name)?.[1]) || undefined);

const latest = await fetchOk(`${REPO}/commits/production?pagelen=1`);
const { hash, date } = latest.values[0];
const file = (name) => fetchOk(`${REPO}/src/${hash}/tools/${name}`);
const [staticsFile, wormholesFile] = [await file('statics.json'), await file('wormholes.json')];

// 已知空间里也有带固定洞的星系（Turnur），一并保留，页面只用得到虫洞空间的
const statics = Object.fromEntries(
  Object.entries(staticsFile)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, codes]) => [name, codes.join(' ')]),
);

const origins = {};
/** 去向是某个具体星系的虫洞；流浪者虫洞各自就是一个等级，不用列 */
const destinations = {};
for (const [code, row] of Object.entries(wormholesFile).sort(([a], [b]) => (a < b ? -1 : 1))) {
  origins[code] = [row.from].flat().map(classOf).filter(Boolean);
  if (!classOf(row.leadsTo) && !/^J\d{6}$/.test(row.leadsTo)) destinations[code] = row.leadsTo;
}

if (Object.keys(statics).length < 2600 || Object.keys(origins).length < 80) {
  throw new Error('Tripwire data looks incomplete');
}

// 一行一条，方便看每次更新改了什么
const lines = (value) =>
  `{\n${Object.entries(value)
    .map(([key, entry]) => `    ${JSON.stringify(key)}: ${JSON.stringify(entry)}`)
    .join(',\n')}\n  }`;
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(
  OUT_FILE,
  `{
  "source": "https://bitbucket.org/daimian/tripwire",
  "commit": ${JSON.stringify(hash)},
  "date": ${JSON.stringify(date.slice(0, 10))},
  "destinations": ${lines(destinations)},
  "origins": ${lines(origins)},
  "statics": ${lines(statics)}
}
`,
);
console.log(
  `wrote ${OUT_FILE}: ${Object.keys(statics).length} systems, ${Object.keys(origins).length} wormhole codes (${hash.slice(0, 8)}, ${date})`,
);
