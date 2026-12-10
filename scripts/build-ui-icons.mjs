#!/usr/bin/env node
/**
 * 生成界面图标：public/ui-icons/{iconID}.png 与 src/core/sde/uiIconIds.json。
 *
 * 数据来源：TurtleTools（SentientTurtle/EVE-TurtleTools）发布的 Utility.Icons.zip，
 * 里面的文件名与 SDE 的 iconFile（去掉 res:/ui/texture/ 前缀）一致。
 * 压缩包约 49MB，请手动下载到仓库之外，再把路径传给本脚本：
 *   https://github.com/SentientTurtle/EVE-TurtleTools/releases/download/icons-3759378/Utility.Icons.zip
 *
 * 用法：npm run icons:ui -- <Utility.Icons.zip 的路径>
 * 依赖：Node 内置 fetch / zlib，不需要第三方依赖。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SDE_BASE = 'https://sde.evetech.net/tranquility/latest';
const OUT_DIR = path.join(process.cwd(), 'public', 'ui-icons');
const IDS_FILE = path.join(process.cwd(), 'src', 'api', 'sde', 'uiIconIds.json');
const PREFIX = 'res:/ui/texture/';

const zipPath = process.argv[2];
if (!zipPath || !fs.existsSync(zipPath)) {
  console.error('用法：npm run icons:ui -- <Utility.Icons.zip 的路径>');
  process.exit(1);
}

async function fetchJsonl(name) {
  const response = await fetch(`${SDE_BASE}/${name}`, { redirect: 'follow' });
  if (!response.ok) {
    console.error(`[ui-icons] HTTP ${response.status} for ${name}`);
    process.exit(1);
  }
  return (await response.text())
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

/** 读取 zip 的中央目录，返回 小写路径 -> 条目 */
function readZipDirectory(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('不是有效的 zip 文件');
  let count = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || offset === 0xffffffff) throw new Error('暂不支持 zip64');
  const entries = new Map();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(offset) !== 0x02014b50) throw new Error('中央目录损坏');
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localOffset = buf.readUInt32LE(offset + 42);
    const name = buf.toString('utf8', offset + 46, offset + 46 + nameLen);
    entries.set(name.toLowerCase(), { name, method, compressedSize, localOffset });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function extract(buf, entry) {
  const o = entry.localOffset;
  if (buf.readUInt32LE(o) !== 0x04034b50) throw new Error(`本地文件头损坏：${entry.name}`);
  const start = o + 30 + buf.readUInt16LE(o + 26) + buf.readUInt16LE(o + 28);
  const data = buf.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return data;
  if (entry.method === 8) return zlib.inflateRawSync(data);
  throw new Error(`不支持的压缩方式 ${entry.method}：${entry.name}`);
}

// 站内用 iconID 的来源：市场分组、分类、分组（列表图标），以及属性（暂无展示处，只打包）
const SOURCES = ['marketGroups', 'categories', 'groups', 'dogmaAttributes'];
const [icons, ...tables] = await Promise.all([
  fetchJsonl('icons.jsonl'),
  ...SOURCES.map((name) => fetchJsonl(`${name}.jsonl`)),
]);
const iconFiles = new Map(icons.map((entry) => [entry.iconID ?? entry._key, entry.iconFile]));
const perSource = SOURCES.map((name, i) => [
  name,
  new Set(tables[i].map((row) => row.iconID).filter((id) => id !== undefined)),
]);
const wanted = [...new Set(perSource.flatMap(([, ids]) => [...ids]))];

const zip = fs.readFileSync(zipPath);
const entries = readZipDirectory(zip);

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const hit = [];
const miss = [];
let bytes = 0;
for (const id of wanted) {
  const file = iconFiles.get(id);
  const rel = file?.toLowerCase().startsWith(PREFIX) ? file.slice(PREFIX.length).toLowerCase() : undefined;
  const entry = rel ? entries.get(rel) : undefined;
  if (!entry) {
    miss.push(id);
    continue;
  }
  const png = extract(zip, entry);
  fs.writeFileSync(path.join(OUT_DIR, `${id}.png`), png);
  bytes += png.length;
  hit.push(id);
}
hit.sort((a, b) => a - b);
const hitSet = new Set(hit);
fs.writeFileSync(IDS_FILE, `${JSON.stringify(hit)}\n`);

for (const [name, ids] of perSource) {
  const have = [...ids].filter((id) => hitSet.has(id));
  console.log(`[ui-icons] ${name}：${ids.size} 个 iconID，命中 ${have.length}，缺失 ${ids.size - have.length}`);
}
console.log(`[ui-icons] 去重后共 ${wanted.length} 个 iconID，命中 ${hit.length}，缺失 ${miss.length}`);
console.log(`[ui-icons] 图标总体积 ${(bytes / 1024).toFixed(0)} KB`);
if (miss.length) console.log(`[ui-icons] 缺失的 iconID（回退到代表物品图标）：${miss.join(', ')}`);
