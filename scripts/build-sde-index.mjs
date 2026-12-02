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
const SEARCH_OUT_FILE = path.join(process.cwd(), 'public', 'sde', 'types-search.json');
const SYSTEMS_OUT_FILE = path.join(process.cwd(), 'public', 'sde', 'systems-search.json');
const GATES_OUT_FILE = path.join(process.cwd(), 'public', 'sde', 'gates.json');
const MIN_GATE_COUNT = 1000;
const FITTING_OUT_FILE = path.join(process.cwd(), 'public', 'sde', 'fitting-index.json');
const MIN_TYPE_COUNT = 10000;
const MIN_PUBLISHED_COUNT = 10000;
const MIN_SYSTEM_COUNT = 4000;
/** 装配用得到的分类：舰船 6、装备 7、弹药 8、技能 16、无人机 18、增效剂 20、子系统 32、改装件 87 */
const FITTING_CATEGORIES = new Set([6, 7, 8, 16, 18, 20, 22, 23, 32, 65, 66, 87]);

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

// 分组 → 分类，用于给装配索引筛选物品（types 记录里只有 groupID）
const groupsUrl = `${SDE_BASE}/${TENANT}/${info.release}/groups.jsonl`;
console.log(`[sde:index] downloading ${groupsUrl}`);
const groupsResponse = await fetchOk(groupsUrl);
const groupCategory = new Map();
for await (const line of readline.createInterface({
  input: Readable.fromWeb(groupsResponse.body),
  crlfDelay: Infinity,
})) {
  const trimmed = line.trim();
  if (!trimmed) {
    continue;
  }
  try {
    const record = JSON.parse(trimmed);
    if (typeof record.groupID === 'number' && typeof record.categoryID === 'number') {
      groupCategory.set(record.groupID, record.categoryID);
    }
  } catch {
    // 单个坏行不影响整体
  }
}
console.log(`[sde:index] loaded ${groupCategory.size} groups`);

console.log(`[sde:index] downloading ${typesUrl}`);
const typesResponse = await fetchOk(typesUrl);

/** @type {Record<string, {published: number[], unpublished: number[]}>} */
const groupTypes = {};
/** @type {[number, string, string, number, number][]} typeID, en, zh, groupID, marketGroupID */
const searchTypes = [];
/** @type {[number, number, number, number, number][]} typeID, categoryID, groupID, metaGroupID, marketGroupID */
const fittingTypes = [];
/** typeID → variationParentTypeID（SDE types 记录自带） */
const variationParent = new Map();
let typeCount = 0;
let publishedCount = 0;
let badLines = 0;

const cleanName = (value) =>
  typeof value === 'string' ? value.replace(/[\t\n\r]+/g, ' ').trim() : '';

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
  if (typeof record.variationParentTypeID === 'number' && record.variationParentTypeID > 0) {
    variationParent.set(record.typeID, record.variationParentTypeID);
  }
  const key = String(record.groupID);
  const entry = (groupTypes[key] ??= { published: [], unpublished: [] });
  if (record.published === true) {
    entry.published.push(record.typeID);
    publishedCount++;
    const names = record.name ?? {};
    const localizedNames = Object.fromEntries(
      Object.entries(names)
        .map(([lang, value]) => [lang, cleanName(value)])
        .filter(([, value]) => Boolean(value)),
    );
    searchTypes.push([
      record.typeID,
      cleanName(names.en),
      cleanName(names.zh),
      record.groupID,
      typeof record.marketGroupID === 'number' ? record.marketGroupID : 0,
      localizedNames,
    ]);

    const categoryID = groupCategory.get(record.groupID);
    if (categoryID !== undefined && FITTING_CATEGORIES.has(categoryID)) {
      fittingTypes.push([
        record.typeID,
        categoryID,
        record.groupID,
        typeof record.metaGroupID === 'number' ? record.metaGroupID : 0,
        typeof record.marketGroupID === 'number' ? record.marketGroupID : 0,
      ]);
    }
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

// 装配索引补充槽位类型和 CPU/PG/校准需求。
// 槽位标记效果：12 high / 13 mid / 11 low / 2663 rig / 3772 subsystem。
// 这里不用 public/sde/index.json 的 groupTypes，而是直接读 typeDogma，保证每个 typeID 都有数据。
const fittingIDs = new Set(fittingTypes.map((row) => row[0]));
const typeStats = new Map();
const typeDogmaUrl = `${SDE_BASE}/${TENANT}/${info.release}/typeDogma.jsonl`;
console.log(`[sde:index] downloading ${typeDogmaUrl}`);
const typeDogmaResponse = await fetchOk(typeDogmaUrl);
for await (const line of readline.createInterface({
  input: Readable.fromWeb(typeDogmaResponse.body),
  crlfDelay: Infinity,
})) {
  const trimmed = line.trim();
  if (!trimmed) {
    continue;
  }
  let record;
  try {
    record = JSON.parse(trimmed);
  } catch {
    continue;
  }
  if (typeof record.typeID !== 'number' || !fittingIDs.has(record.typeID)) {
    continue;
  }
  const effects = new Set((record.dogmaEffects ?? []).map((effect) => effect.effectID));
  const slot = effects.has(12) ? 1 : effects.has(13) ? 2 : effects.has(11) ? 3 : effects.has(2663) ? 4 : effects.has(3772) ? 5 : 0;
  const attributes = new Map((record.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]));
  const shipTypes = [1302, 1303, 1304, 1305]
    .map((id) => attributes.get(id))
    .filter((value) => typeof value === 'number' && value > 0);
  const shipGroups = [1298, 1299, 1300, 1301]
    .map((id) => attributes.get(id))
    .filter((value) => typeof value === 'number' && value > 0);
  const rigSize = attributes.get(1547) ?? 0;
  const boosterSlot = attributes.get(1087) ?? 0;
  const droneBandwidth = attributes.get(1272) ?? 0;
  typeStats.set(record.typeID, [
    slot,
    attributes.get(50) ?? 0,
    attributes.get(30) ?? 0,
    attributes.get(1153) ?? 0,
    shipTypes.length > 0 ? shipTypes : 0,
    shipGroups.length > 0 ? shipGroups : 0,
    rigSize,
    boosterSlot,
    droneBandwidth,
  ]);
}
console.log(`[sde:index] loaded typeDogma for ${typeStats.size} fitting types`);

const familyRoot = (typeID) => {
  let current = typeID;
  const seen = new Set();
  while (variationParent.has(current) && !seen.has(current)) {
    seen.add(current);
    current = variationParent.get(current);
  }
  return current;
};

for (let i = 0; i < fittingTypes.length; i++) {
  const row = fittingTypes[i];
  const stats = typeStats.get(row[0]) ?? [0, 0, 0, 0, 0, 0, 0, 0, 0];
  fittingTypes[i] = [
    ...row,
    ...stats.slice(0, 7),
    familyRoot(row[0]),
    stats[7] ?? 0,
    stats[8] ?? 0,
  ];
}

const generatedAt = new Date().toISOString();

const payload = {
  release: info.release,
  buildNumber: info.buildNumber,
  generatedAt,
  groupTypes,
};

fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(payload));

const sizeKb = (fs.statSync(OUT_FILE).size / 1024).toFixed(1);
console.log(
  `[sde:index] wrote ${OUT_FILE} (${sizeKb} KB, ${typeCount} types, ${Object.keys(groupTypes).length} groups)`,
);

searchTypes.sort((a, b) => a[0] - b[0]);
const searchPayload = {
  release: info.release,
  generatedAt,
  types: searchTypes,
};

fs.writeFileSync(SEARCH_OUT_FILE, JSON.stringify(searchPayload));
const searchSizeKb = (fs.statSync(SEARCH_OUT_FILE).size / 1024).toFixed(1);
console.log(
  `[sde:index] wrote ${SEARCH_OUT_FILE} (${searchSizeKb} KB, ${publishedCount} published types)`,
);

// 星系搜索索引：工业计算器的设施选择、跳数排序都要用
const systemsUrl = `${SDE_BASE}/${TENANT}/${info.release}/mapSolarSystems.jsonl`;
console.log(`[sde:index] downloading ${systemsUrl}`);
const systemsResponse = await fetchOk(systemsUrl);

/** @type {[number, string, string, number, number, Record<string, string>?][]} solarSystemID, en, zh, regionID, securityStatus, 其它语言 */
const systems = [];
let systemCount = 0;
let badSystemLines = 0;

const systemsReader = readline.createInterface({
  input: Readable.fromWeb(systemsResponse.body),
  crlfDelay: Infinity,
});

for await (const line of systemsReader) {
  const trimmed = line.trim();
  if (!trimmed) {
    continue;
  }
  let record;
  try {
    record = JSON.parse(trimmed);
  } catch {
    badSystemLines++;
    continue;
  }
  if (typeof record.solarSystemID !== 'number' || typeof record.regionID !== 'number') {
    badSystemLines++;
    continue;
  }
  const names = record.name ?? {};
  const row = [
    record.solarSystemID,
    cleanName(names.en),
    cleanName(names.zh),
    record.regionID,
    typeof record.securityStatus === 'number' ? record.securityStatus : 0,
  ];
  // en / zh 已经在固定列里；其它语言大多和 en 相同，只存不同的部分，缺失时前端回退到 en
  const otherNames = Object.entries(names)
    .map(([lang, value]) => [lang, cleanName(value)])
    .filter(([lang, value]) => lang !== 'en' && lang !== 'zh' && value && value !== row[1]);
  if (otherNames.length > 0) {
    row.push(Object.fromEntries(otherNames));
  }
  systems.push(row);
  systemCount++;
}

if (badSystemLines > 0) {
  console.warn(`[sde:index] skipped ${badSystemLines} malformed system lines`);
}

systems.sort((a, b) => a[0] - b[0]);
fs.writeFileSync(
  SYSTEMS_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, systems }),
);
const systemsSizeKb = (fs.statSync(SYSTEMS_OUT_FILE).size / 1024).toFixed(1);
console.log(
  `[sde:index] wrote ${SYSTEMS_OUT_FILE} (${systemsSizeKb} KB, ${systemCount} systems)`,
);

// 星门连接图：订单标记在本地算路线和跳数（只存无向边的星系 ID 对）
const gatesUrl = `${SDE_BASE}/${TENANT}/${info.release}/mapStargates.jsonl`;
console.log(`[sde:index] downloading ${gatesUrl}`);
const gatesResponse = await fetchOk(gatesUrl);
const gateEdges = new Map();
let gateCount = 0;
for await (const line of readline.createInterface({
  input: Readable.fromWeb(gatesResponse.body),
  crlfDelay: Infinity,
})) {
  const trimmed = line.trim();
  if (!trimmed) {
    continue;
  }
  try {
    const record = JSON.parse(trimmed);
    const from = record.solarSystemID;
    const to = record.destination?.solarSystemID;
    if (Number.isInteger(from) && Number.isInteger(to) && from !== to) {
      gateEdges.set(from < to ? `${from}-${to}` : `${to}-${from}`, from < to ? [from, to] : [to, from]);
      gateCount++;
    }
  } catch {
    // 跳过损坏的行，数量不足时下面会报错
  }
}
fs.writeFileSync(
  GATES_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, edges: [...gateEdges.values()] }),
);
console.log(
  `[sde:index] wrote ${GATES_OUT_FILE} (${(fs.statSync(GATES_OUT_FILE).size / 1024).toFixed(1)} KB, ${gateEdges.size} connections from ${gateCount} gates)`,
);
if (gateCount < MIN_GATE_COUNT) {
  console.error(`[sde:index] gate count ${gateCount} < ${MIN_GATE_COUNT}, looks like a broken download`);
  process.exit(1);
}

// 装配索引：只含舰船/装备/弹药/技能/无人机/增效剂/子系统/改装件
fittingTypes.sort((a, b) => a[0] - b[0]);
fs.writeFileSync(
  FITTING_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, types: fittingTypes }),
);
const fittingSizeKb = (fs.statSync(FITTING_OUT_FILE).size / 1024).toFixed(1);
console.log(
  `[sde:index] wrote ${FITTING_OUT_FILE} (${fittingSizeKb} KB, ${fittingTypes.length} fitting types)`,
);

if (typeCount < MIN_TYPE_COUNT) {
  console.error(`[sde:index] type count ${typeCount} < ${MIN_TYPE_COUNT}, looks like a broken download`);
  process.exit(1);
}

if (publishedCount < MIN_PUBLISHED_COUNT) {
  console.error(
    `[sde:index] published type count ${publishedCount} < ${MIN_PUBLISHED_COUNT}, looks like a broken download`,
  );
  process.exit(1);
}

if (systemCount < MIN_SYSTEM_COUNT) {
  console.error(
    `[sde:index] system count ${systemCount} < ${MIN_SYSTEM_COUNT}, looks like a broken download`,
  );
  process.exit(1);
}
