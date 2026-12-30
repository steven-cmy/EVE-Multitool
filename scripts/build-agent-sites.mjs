#!/usr/bin/env node
/**
 * 更新 src/modules/agents/data/sites.json：太空代理人所在信标的名称。
 *
 * 为什么需要：SDE 只给信标的编号（agentsInSpace.dungeonID），没有名称，名称只在客户端里。
 * 这些信标多年不变，而读一次要下载约 95 MB 的客户端文件，所以不放进每天的索引生成。
 *
 * 用法：node scripts/build-agent-sites.mjs（需要联网，手动运行；构建和 CI 不会运行它）。
 * 页面上出现“未知信标”时再运行一次。文件结构变了会报错，不写文件，旧的照常能用。
 */
import fs from 'node:fs';
import path from 'node:path';
import { openClient } from './clientMap.mjs';

const OUT_FILE = path.join(process.cwd(), 'src/modules/agents/data/sites.json');
/** 前 16 字节是结构指纹；没有列名。键在最前，其余是下面几列的位置 */
const AGENTS = {
  path: 'res:/staticdata/agentsinspace.fsdbinary',
  layout: 'e988f3b0c8940ca01fb730e9ff6c2618',
  size: 20,
  dungeon: 4,
};
const DUNGEONS = {
  path: 'res:/staticdata/dungeons.fsdbinary',
  layout: '191cc12001f4a94c997ca09257fdd02d',
  size: 120,
  name: 80,
  entry: 88,
};
/** 入口是这种物品的要用探针扫描，不在总览里 */
const SIGNATURE = 25880;
const LANGS = { de: 'de', en: 'en-us', es: 'es', fr: 'fr', ja: 'ja', ko: 'ko', ru: 'ru', zh: 'zh' };

/** 最外层字典的每条记录从哪里开始；指针从 0x18 算起，0 是没有 */
function* rows(data, { path: file, layout, size }) {
  const found = data.subarray(0, 16).toString('hex');
  if (found !== layout) throw new Error(`${file} has a new layout (${found})`);
  const count = (at) => Number(data.readBigUInt64LE(at));
  const to = (at) => (count(at) ? count(at) + 0x18 : 0);
  const table = to(0x20);
  for (let k = 0; k < count(table); k++) {
    const bucket = to(table + 8 + 8 * k);
    if (bucket) for (let j = 0; j < count(bucket); j++) yield bucket + 8 + j * size;
  }
}

/**
 * 从某种语言的文字表里挑几条。文件是文本格式的 pickle，每条固定两行：`I<编号>`、`(V<文字>`；
 * 只按这个样子找，不执行里面的内容。
 */
function pickTexts(data, wanted) {
  const texts = new Map();
  for (const [, id, text] of data.toString('latin1').matchAll(/\ns?I(\d+)\n\(V(.*)/g)) {
    if (!wanted.has(Number(id))) continue;
    const plain = text.replace(/\\u([0-9a-f]{4})/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
    texts.set(Number(id), plain.trim());
  }
  if (texts.size < wanted.size) throw new Error(`only ${texts.size} of ${wanted.size} texts`);
  return texts;
}

const { build } = await (await fetch('https://binaries.eveonline.com/eveclient_TQ.json')).json();
const client = await openClient(build);
const agents = await client.read(AGENTS.path);
const used = new Set([...rows(agents, AGENTS)].map((at) => agents.readUInt32LE(at + AGENTS.dungeon)));
const dungeons = await client.read(DUNGEONS.path);
const sites = new Map();
for (const at of rows(dungeons, DUNGEONS)) {
  const id = dungeons.readUInt32LE(at);
  if (!used.has(id)) continue;
  sites.set(id, {
    text: dungeons.readUInt32LE(at + DUNGEONS.name),
    scan: dungeons.readUInt32LE(at + DUNGEONS.entry) === SIGNATURE,
  });
}
const wanted = new Set([...sites.values()].map((site) => site.text));
const names = {};
for (const [lang, file] of Object.entries(LANGS)) {
  const data = await client.read(`res:/localizationfsd/localization_fsd_${file}.pickle`);
  names[lang] = pickTexts(data, wanted);
}

const lines = [...sites]
  .sort((a, b) => a[0] - b[0])
  .map(([id, { text, scan }]) => {
    const en = names.en.get(text);
    const name = Object.fromEntries(
      Object.keys(LANGS).flatMap((lang) => {
        const value = names[lang].get(text);
        return value && (lang === 'en' || value !== en) ? [[lang, value]] : [];
      }),
    );
    return `    "${id}": ${JSON.stringify(scan ? { name, scan } : { name })}`;
  });
if (lines.length < 150) throw new Error(`only ${lines.length} sites`);
fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, `{\n  "client": ${build},\n  "sites": {\n${lines.join(',\n')}\n  }\n}\n`);
console.log(`wrote ${OUT_FILE}: ${lines.length} sites (client ${build})`);
