#!/usr/bin/env node
/**
 * 更新总览编辑器的“已有物品组”清单：清单之外的组在预设列表里标 NEW。
 *
 * 游戏出大版本之后运行一次，填这个大版本之前最后一个 SDE 的 build、版本名和上线日期：
 *   node scripts/update-overview-known-groups.mjs 3670638 "Fractured Skies" 2026-11-10
 *
 * 官方只保留最近两个 SDE 发布，旧的从 EVE Ref 的存档读（https://data.everef.net/ccp/sde/）；
 * 用 Range 请求只取压缩包里的 groups.jsonl，不下载整个 100 MB 的包。
 */
import fs from 'node:fs';
import zlib from 'node:zlib';

const OUT_FILE = 'src/modules/overview/domain/knownGroups.json';
const TAIL = 65_600;
const [build, expansion, date] = process.argv.slice(2);
if (!/^\d+$/.test(build ?? '') || !expansion || !/^\d{4}-\d\d-\d\d$/.test(date ?? '')) {
  console.error('usage: update-overview-known-groups.mjs <build> <expansion> <yyyy-mm-dd>');
  process.exit(1);
}

const headers = { 'user-agent': 'eve-multitool-build-script' };

async function archiveOf() {
  // 存档按发布年份分目录；大版本在年初时，前一个 SDE 可能在上一年
  const year = Number(date.slice(0, 4));
  for (const folder of [year, year - 1]) {
    const url = `https://data.everef.net/ccp/sde/${folder}/eve-online-static-data-${build}-jsonl.zip`;
    const response = await fetch(url, { method: 'HEAD', headers });
    if (response.ok) return { url, size: Number(response.headers.get('content-length')) };
  }
  throw new Error(`build ${build} is not in the EVE Ref archive`);
}

const { url, size } = await archiveOf();
async function read(from, to) {
  const response = await fetch(url, { headers: { ...headers, range: `bytes=${from}-${to}` } });
  if (response.status !== 206) throw new Error(`HTTP ${response.status} for ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

/** 从压缩包的目录里找到一个文件，只读它那一段 */
async function readEntry(wanted) {
  const tail = await read(Math.max(0, size - TAIL), size - 1);
  const end = tail.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  if (end < 0) throw new Error('zip directory not found');
  const start = tail.readUInt32LE(end + 16);
  const directory = await read(start, start + tail.readUInt32LE(end + 12) - 1);
  for (let at = 0; at < directory.length;) {
    const nameLength = directory.readUInt16LE(at + 28);
    const name = directory.toString('utf8', at + 46, at + 46 + nameLength);
    if (name.split('/').pop() === wanted) {
      const offset = directory.readUInt32LE(at + 42);
      const local = await read(offset, offset + 29);
      const data = offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
      const packed = await read(data, data + directory.readUInt32LE(at + 20) - 1);
      return zlib.inflateRawSync(packed).toString('utf8');
    }
    at += 46 + nameLength + directory.readUInt16LE(at + 30) + directory.readUInt16LE(at + 32);
  }
  throw new Error(`${wanted} not found in ${url}`);
}

const ids = (await readEntry('groups.jsonl'))
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line)._key)
  .sort((a, b) => a - b);
if (ids.length < 1000) throw new Error(`only ${ids.length} groups, refusing to write`);

/** 连续的编号合成 [起, 止] */
const ranges = [];
for (const id of ids) {
  const last = ranges.at(-1);
  if (last && last[1] === id - 1) last[1] = id;
  else ranges.push([id, id]);
}
fs.writeFileSync(
  OUT_FILE,
  `{\n  "expansion": ${JSON.stringify(expansion)},\n  "date": "${date}",\n  "build": ${build},\n  "ranges": ${JSON.stringify(ranges.flat())}\n}\n`,
);
console.log(`[overview] ${ids.length} groups before ${expansion} written to ${OUT_FILE}`);
