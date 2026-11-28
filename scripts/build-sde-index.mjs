#!/usr/bin/env node
/**
 * 生成 public/sde/index.json：SDE 的「分组 -> 物品 id」反向索引。
 *
 * 为什么需要：SDE 没有 group 到 types 的反向关系，只能从 25MB 的 types 整表算出来。
 * 所以把它放到构建时做，前端只下载这个几百 KB 的小索引。
 *
 * 用法：npm run sde:index
 * 依赖：Node 22+ 内置 fetch，不需要任何第三方依赖。
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { Readable } from 'node:stream';

const SDE_BASE = 'https://sde.evetech.net';
const TENANT = 'tranquility';
const OUT_FILE = path.join(process.cwd(), 'public', 'sde', 'index.json');
const MIN_TYPE_COUNT = 10000;

async function fetchOk(url) {
  const response = await fetch(url);
  if (!response.ok) {
    console.error(`[sde:index] HTTP ${response.status} for ${url}`);
    process.exit(1);
  }
  return response;
}

const infoResponse = await fetchOk(`${SDE_BASE}/${TENANT}/latest/`);
const info = await infoResponse.json();
if (!info?.release || !info?.buildNumber) {
  console.error(`[sde:index] unexpected release info: ${JSON.stringify(info).slice(0, 200)}`);
  process.exit(1);
}
console.log(`[sde:index] release ${info.release} (build ${info.buildNumber})`);

// 用具体 release，避免和上一步之间刚好跨了一个 release
const typesUrl = `${SDE_BASE}/${TENANT}/${info.release}/types.jsonl`;
console.log(`[sde:index] downloading ${typesUrl}`);
const typesResponse = await fetchOk(typesUrl);

/** @type {Record<string, {published: number[], unpublished: number[]}>} */
const groupTypes = {};
let typeCount = 0;
let badLines = 0;

const reader = readline.createInterface({
  input: Readable.fromWeb(typesResponse.body),
  crlfDelay: Infinity,
});

for await (const line of reader) {
  const trimmed = line.trim();
  if (!trimmed) {
    continue;
  }
  let record;
  try {
    record = JSON.parse(trimmed);
  } catch {
    badLines++;
    continue;
  }
  if (typeof record.typeID !== 'number' || typeof record.groupID !== 'number') {
    badLines++;
    continue;
  }
  const key = String(record.groupID);
  const entry = (groupTypes[key] ??= { published: [], unpublished: [] });
  if (record.published === true) {
    entry.published.push(record.typeID);
  } else {
    entry.unpublished.push(record.typeID);
  }
  typeCount++;
}

if (badLines > 0) {
  console.warn(`[sde:index] skipped ${badLines} malformed lines`);
}

for (const key of Object.keys(groupTypes)) {
  groupTypes[key].published.sort((a, b) => a - b);
  groupTypes[key].unpublished.sort((a, b) => a - b);
}

const payload = {
  release: info.release,
  buildNumber: info.buildNumber,
  generatedAt: new Date().toISOString(),
  groupTypes,
};

fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(payload));

const sizeKb = (fs.statSync(OUT_FILE).size / 1024).toFixed(1);
console.log(
  `[sde:index] wrote ${OUT_FILE} (${sizeKb} KB, ${typeCount} types, ${Object.keys(groupTypes).length} groups)`,
);

if (typeCount < MIN_TYPE_COUNT) {
  console.error(`[sde:index] type count ${typeCount} < ${MIN_TYPE_COUNT}, looks like a broken download`);
  process.exit(1);
}
