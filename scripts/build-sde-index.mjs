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
import { buildRigRows, LAB_RIG_GROUPS, MANUFACTURING_RIG_GROUPS } from './sdeRigs.mjs';
import { computeTypeFlags, createRefiningCollector } from './typeFlags.mjs';
import { eachRecord, jsonlRecords } from './jsonl.mjs';
import { buildSystemPlanets } from './systemPlanets.mjs';
import { buildMapCharacter } from './mapCharacter.mjs';
import { arcMissionIDs, buildAgents, buildEpicArcs, keyOf, researchFields } from './agents.mjs';
import {
  createDungeonsCollector,
  EMPTY_LIST,
  EMPTY_SHARD,
  readDungeons,
  readMessages,
  ROOM_FILES,
} from './dungeons.mjs';
import { createMissionRewardsCollector } from './missionRewards.mjs';
import { buildDungeonDrops, droppedTypes } from './dungeonDrops.mjs';
import { createNpcsCollector, readSpawns, titlesOf } from './dungeonNpcs.mjs';
import { countSystemServices, starClass } from './systemServices.mjs';
import { createListsCollector } from './sdeLists.mjs';
import { createWormholesCollector } from './wormholes.mjs';
import {
  createWormholeSkiesCollector,
  readViews,
  SKIES_FILE,
  VIEW_FILES,
} from './wormholeSkies.mjs';
import { createLandmarksCollector } from './landmarks.mjs';
import { createStarbasesCollector } from './starbases.mjs';
import { buildNpcNames } from './npcNames.mjs';
import { createVariationsCollector } from './typeVariations.mjs';
import { createModelsCollector, MODEL_LIST_TABLES, wrecksIn } from './modelLists.mjs';
import { openClient, oreRows, readBelts, readLandmarks, readWrecks } from './clientMap.mjs';

// SDE_BASE 主要给测试用（指向假服务器）；SDE_OUT_DIR 让 sde-index 容器写到自己的目录，默认 public/sde
const SDE_BASE = (process.env.SDE_BASE || 'https://sde.evetech.net').replace(/\/+$/, '');
const TENANT = 'tranquility';
const OUT_DIR = process.env.SDE_OUT_DIR
  ? path.resolve(process.env.SDE_OUT_DIR)
  : path.join(process.cwd(), 'public', 'sde');
const OUT_FILE = path.join(OUT_DIR, 'index.json');
const SEARCH_OUT_FILE = path.join(OUT_DIR, 'types-search.json');
/** 未发布的物品：单独一个文件，只有打开“包含未发布物品”时才下载 */
const UNPUBLISHED_OUT_FILE = path.join(OUT_DIR, 'types-unpublished.json');
const SYSTEMS_OUT_FILE = path.join(OUT_DIR, 'systems-search.json');
const GATES_OUT_FILE = path.join(OUT_DIR, 'gates.json');
const GATE_POSITIONS_OUT_FILE = path.join(OUT_DIR, 'gate-positions.json');
const POSITIONS_OUT_FILE = path.join(OUT_DIR, 'system-positions.json');
const NPC_NULL_OUT_FILE = path.join(OUT_DIR, 'npc-null-systems.json');
const POSITIONS_2D_OUT_FILE = path.join(OUT_DIR, 'system-positions-2d.json');
const MAP_OUT_FILE = path.join(OUT_DIR, 'map-universe.json');
const LANDMARKS_OUT_FILE = path.join(OUT_DIR, 'map-landmarks.json');
const REGION_DESCRIPTIONS_OUT_FILE = path.join(OUT_DIR, 'region-descriptions.json');
/** 小行星带的矿石：每个星系的合计，和每条带的明细（较大，选中小行星带才下载） */
const ORE_OUT_FILE = path.join(OUT_DIR, 'map-ore.json');
const BELTS_OUT_FILE = path.join(OUT_DIR, 'belt-ores.json');
/** 上一份索引：客户端数据取不到时沿用里面的 */
const PREVIOUS_DIR = process.env.SDE_PREVIOUS_DIR || OUT_DIR;
/** 跳跃引擎距离（光年）属性，和「跳跃引擎校正」技能每级的百分比加成属性 */
const ATTRIBUTE_JUMP_RANGE = 867;
const ATTRIBUTE_JUMP_RANGE_BONUS = 870;
const SKILL_JUMP_DRIVE_CALIBRATION = 21611;
const MIN_GATE_COUNT = 1000;
const MIN_AGENT_COUNT = 10000;
const MIN_AGENT_SITE_COUNT = 100;
const MIN_EPIC_ARC_COUNT = 15;
/** 1 光年 = 9.4607304725808e15 米（SDE 的星系坐标单位是米，与 src/core/sde/distance.ts 保持一致） */
const METERS_PER_LIGHT_YEAR = 9.4607304725808e15;
const FITTING_OUT_FILE = path.join(OUT_DIR, 'fitting-index.json');
const RELATIONS_OUT_FILE = path.join(OUT_DIR, 'type-relations.json');
const TYPE_FLAGS_OUT_FILE = path.join(OUT_DIR, 'type-flags.json');
const LISTS_OUT_FILE = path.join(OUT_DIR, 'lists.json');
const WORMHOLES_OUT_FILE = path.join(OUT_DIR, 'wormholes.json');
const STARBASES_OUT_FILE = path.join(OUT_DIR, 'starbases.json');
const NPC_NAMES_OUT_FILE = path.join(OUT_DIR, 'npc-names.json');
const VARIATIONS_OUT_FILE = path.join(OUT_DIR, 'type-variations.json');
const MODEL_TYPES_OUT_FILE = path.join(OUT_DIR, 'model-types.json');
const MODEL_RECIPES_OUT_FILE = path.join(OUT_DIR, 'model-recipes.json');
const RIGS_OUT_FILE = path.join(OUT_DIR, 'rigs.json');
const MIN_TYPE_COUNT = 10000;
const MIN_PUBLISHED_COUNT = 10000;
const MIN_SYSTEM_COUNT = 4000;
const MIN_WORMHOLE_SYSTEM_COUNT = 2000;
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
/** [groupID, categoryID, 英文名]，给工具清单索引用 */
const groupRecords = [];
const starbasesCollector = createStarbasesCollector();
const variationsCollector = createVariationsCollector();
const modelsCollector = createModelsCollector();
const dungeonsCollector = createDungeonsCollector();
const spawns = readSpawns();
const npcsCollector = createNpcsCollector(spawns);
await eachRecord(groupsResponse.body, 'groups.jsonl', (record) => {
  if (typeof record.groupID === 'number' && typeof record.categoryID === 'number') {
    groupCategory.set(record.groupID, record.categoryID);
    starbasesCollector.addGroup(record);
    modelsCollector.addGroup(record);
    groupRecords.push([record.groupID, record.categoryID, record.name?.en]);
  }
});
console.log(`[sde:index] loaded ${groupCategory.size} groups`);

/** 逐条读取一个 jsonl 表（坏行跳过并报数） */
async function readJsonl(name, onRecord) {
  const url = `${SDE_BASE}/${TENANT}/${info.release}/${name}.jsonl`;
  console.log(`[sde:index] downloading ${url}`);
  const response = await fetchOk(url);
  await eachRecord(response.body, `${name}.jsonl`, onRecord);
}

// 工具清单索引（lists.json）要用的两张小表：dogma 效果（名字与修改关系）和市场分组（父子关系）
/** @type {Map<number, { name?: string, modifierInfo?: object[] }>} */
const dogmaEffects = new Map();
await readJsonl('dogmaEffects', (record) => {
  npcsCollector.addEffect(record);
  if (typeof record.effectID === 'number') {
    dogmaEffects.set(record.effectID, { name: record.name, modifierInfo: record.modifierInfo });
  }
});
/** @type {Map<number, number | undefined>} */
const marketGroupParent = new Map();
await readJsonl('marketGroups', (record) => {
  if (typeof record.marketGroupID === 'number') {
    marketGroupParent.set(record.marketGroupID, record.parentGroupID);
    npcsCollector.addMarketGroup(record);
  }
});
// 船型限制属性按名字取：canFitShipGroup01..20、canFitShipType1..12，编号不连续，新增时自动带上
const shipGroupAttributes = [];
const shipTypeAttributes = [];
let capitalAttribute;
const wormholesCollector = createWormholesCollector();
const wormholeSkiesCollector = createWormholeSkiesCollector();
const landmarksCollector = createLandmarksCollector();
await readJsonl('dogmaAttributes', (record) => {
  wormholesCollector.addAttribute(record);
  npcsCollector.addAttribute(record);
  if (/^canFitShipGroup\d+$/.test(record.name)) shipGroupAttributes.push(record.attributeID);
  if (/^canFitShipType\d+$/.test(record.name)) shipTypeAttributes.push(record.attributeID);
  if (record.name === 'isCapitalSize') capitalAttribute = record.attributeID;
});
if (shipGroupAttributes.length === 0 || shipTypeAttributes.length === 0 || !capitalAttribute) {
  console.error('[sde:index] ship restriction attributes not found in dogmaAttributes');
  process.exit(1);
}
/** 装备超过这个体积就是旗舰装备（改装件另按尺寸区分） */
const CAPITAL_VOLUME = 3500;
/** typeID → 体积 */
const typeVolume = new Map();
const listsCollector = createListsCollector({ effects: dogmaEffects });
const refiningCollector = createRefiningCollector();
for (const [groupID, categoryID, englishName] of groupRecords) {
  listsCollector.addGroup(groupID, categoryID, englishName);
}

console.log(`[sde:index] downloading ${typesUrl}`);
const typesResponse = await fetchOk(typesUrl);

/** @type {Record<string, {published: number[], unpublished: number[]}>} */
const groupTypes = {};
/** @type {[number, string, string, number, number][]} typeID, en, zh, groupID, marketGroupID */
const searchTypes = [];
const unpublishedTypes = [];
/** @type {[number, number, number, number, number][]} typeID, categoryID, groupID, metaGroupID, marketGroupID */
const fittingTypes = [];
/** 已发布物品 typeID → groupID，给关系索引用 */
const publishedGroup = new Map();
/** typeID → variationParentTypeID（SDE types 记录自带） */
const variationParent = new Map();
/** 舰船 typeID → factionID / raceID（types 记录自带） */
const shipFaction = new Map();
const shipRace = new Map();
let typeCount = 0;
let publishedCount = 0;
let badTypes = 0;

const cleanName = (value) =>
  typeof value === 'string' ? value.replace(/[\t\n\r]+/g, ' ').trim() : '';

/** 恒星类型 → 光谱型（星图的恒星颜色） */
const SUN_GROUP_ID = 6;
const sunClass = new Map();

for await (const record of jsonlRecords(typesResponse.body, 'types.jsonl')) {
  if (typeof record.typeID !== 'number' || typeof record.groupID !== 'number') {
    badTypes++;
    continue;
  }
  if (typeof record.variationParentTypeID === 'number' && record.variationParentTypeID > 0) {
    variationParent.set(record.typeID, record.variationParentTypeID);
  }
  if (record.groupID === SUN_GROUP_ID) sunClass.set(record.typeID, starClass(record.name?.en));
  const key = String(record.groupID);
  const entry = (groupTypes[key] ??= { published: [], unpublished: [] });
  if (record.published === true) {
    entry.published.push(record.typeID);
    publishedGroup.set(record.typeID, record.groupID);
    typeVolume.set(record.typeID, record.volume ?? 0);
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
      // 第 7、8 位：估价页用，免得每个物品再请求一次记录
      typeof record.volume === 'number' ? record.volume : 0,
      typeof record.metaGroupID === 'number' ? record.metaGroupID : 0,
    ]);

    const categoryID = groupCategory.get(record.groupID);
    refiningCollector.addType(record.typeID, names.en, record.portionSize);
    listsCollector.addType(record.typeID, record.groupID, record.marketGroupID, categoryID, { name: names.en, portionSize: record.portionSize });
    if (categoryID === 6) {
      if (record.factionID > 0) shipFaction.set(record.typeID, record.factionID);
      if (record.raceID > 0) shipRace.set(record.typeID, record.raceID);
    }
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
    const names = record.name ?? {};
    const en = cleanName(names.en);
    // 大多没有翻译，各语言都是英文名：只留和英文不同的，文件小很多
    const localizedNames = Object.fromEntries(
      Object.entries(names)
        .map(([lang, value]) => [lang, cleanName(value)])
        .filter(([, value]) => value && value !== en),
    );
    const zh = cleanName(names.zh);
    if (en || Object.keys(localizedNames).length > 0) {
      unpublishedTypes.push([
        record.typeID,
        en,
        zh === en ? '' : zh,
        record.groupID,
        typeof record.marketGroupID === 'number' ? record.marketGroupID : 0,
        localizedNames,
      ]);
    }
  }
  wormholesCollector.addType(record);
  starbasesCollector.addType(record);
  variationsCollector.addType(record);
  modelsCollector.addType(record);
  dungeonsCollector.addType(record, groupCategory.get(record.groupID));
  npcsCollector.addType(record, groupCategory.get(record.groupID));
  typeCount++;
}

if (badTypes > 0) {
  console.warn(`[sde:index] skipped ${badTypes} types without typeID or groupID`);
}

// 压缩矿的精炼产出；哪些物品能由别的物品精炼得到
await readJsonl('typeMaterials', (record) => {
  listsCollector.addMaterials(record);
  refiningCollector.addMaterials(record);
});
const refining = refiningCollector.finish();

for (const key of Object.keys(groupTypes)) {
  groupTypes[key].published.sort((a, b) => a - b);
  groupTypes[key].unpublished.sort((a, b) => a - b);
}

// 装配索引补充槽位类型和 CPU/PG/校准需求。
// 槽位标记效果：12 high / 13 mid / 11 low / 2663 rig / 3772 subsystem / 6306 service（建筑）。
// 这里不用 public/sde/index.json 的 groupTypes，而是直接读 typeDogma，保证每个 typeID 都有数据。
const fittingIDs = new Set(fittingTypes.map((row) => row[0]));
const typeStats = new Map();
/** 带跳跃引擎的舰船：[typeID, 基础距离（光年）]；每级技能加成百分比 */
const jumpShips = [];
let jumpRangeBonus = 0;
/** 制造改装件：typeID → 属性表（构建 rigs.json 用） */
const rigAttributes = new Map();
const RIG_GROUP_SET = new Set([...MANUFACTURING_RIG_GROUPS, ...LAB_RIG_GROUPS]);

// 物品关系索引（type-relations.json）：详情页 Used by / Used with 标签用。
// 技能需求属性：182/183/184/1285/1289/1290，对应等级 277/278/279/1286/1287/1288。
const SKILL_ATTRS = [
  [182, 277],
  [183, 278],
  [184, 279],
  [1285, 1286],
  [1289, 1287],
  [1290, 1288],
];
// 武器可用弹药组 604/605/606/609/610，弹药尺寸 128。
const CHARGE_GROUP_ATTRS = [604, 605, 606, 609, 610];
const CHARGE_SIZE_ATTR = 128;
/** skillID → [typeID, level, typeID, level, ...] */
const skillUsers = {};
/** [moduleTypeID, chargeSize, ...chargeGroupIDs] */
const chargeUse = [];
/** typeID → chargeSize（只记录有尺寸的已发布物品） */
const chargeSizes = new Map();
const typeDogmaUrl = `${SDE_BASE}/${TENANT}/${info.release}/typeDogma.jsonl`;
console.log(`[sde:index] downloading ${typeDogmaUrl}`);
const typeDogmaResponse = await fetchOk(typeDogmaUrl);
for await (const record of jsonlRecords(typeDogmaResponse.body, 'typeDogma.jsonl')) {
  if (typeof record.typeID !== 'number') {
    continue;
  }
  wormholesCollector.addDogma(record);
  starbasesCollector.addDogma(record);
  npcsCollector.addDogma(record);
  if (record.typeID === SKILL_JUMP_DRIVE_CALIBRATION) {
    jumpRangeBonus =
      (record.dogmaAttributes ?? []).find((a) => a.attributeID === ATTRIBUTE_JUMP_RANGE_BONUS)?.value ?? 0;
  }
  if (groupCategory.get(publishedGroup.get(record.typeID)) === 6) {
    const range = (record.dogmaAttributes ?? []).find((a) => a.attributeID === ATTRIBUTE_JUMP_RANGE)?.value;
    if (range > 0) jumpShips.push([record.typeID, range]);
  }
  if (RIG_GROUP_SET.has(publishedGroup.get(record.typeID))) {
    rigAttributes.set(
      record.typeID,
      new Map((record.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value])),
    );
  }
  if (publishedGroup.has(record.typeID)) {
    listsCollector.addDogma(record);
    const attrs = new Map(
      (record.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]),
    );
    const seenSkills = new Set();
    for (const [skillAttr, levelAttr] of SKILL_ATTRS) {
      const skillID = attrs.get(skillAttr);
      if (typeof skillID === 'number' && skillID > 0 && !seenSkills.has(skillID)) {
        seenSkills.add(skillID);
        (skillUsers[skillID] ??= []).push(record.typeID, attrs.get(levelAttr) ?? 1);
      }
    }
    const groups = CHARGE_GROUP_ATTRS.map((id) => attrs.get(id)).filter(
      (value) => typeof value === 'number' && value > 0,
    );
    if (groups.length > 0) {
      chargeUse.push([record.typeID, attrs.get(CHARGE_SIZE_ATTR) ?? 0, ...groups]);
    }
    if (typeof attrs.get(CHARGE_SIZE_ATTR) === 'number') {
      chargeSizes.set(record.typeID, attrs.get(CHARGE_SIZE_ATTR));
    }
  }
  if (!fittingIDs.has(record.typeID)) {
    continue;
  }
  const effects = new Set((record.dogmaEffects ?? []).map((effect) => effect.effectID));
  const slot = effects.has(12) ? 1 : effects.has(13) ? 2 : effects.has(11) ? 3 : effects.has(2663) ? 4 : effects.has(3772) ? 5 : effects.has(6306) ? 6 : 0;
  const attributes = new Map((record.dogmaAttributes ?? []).map((entry) => [entry.attributeID, entry.value]));
  const shipTypes = shipTypeAttributes
    .map((id) => attributes.get(id))
    .filter((value) => typeof value === 'number' && value > 0);
  const shipGroups = shipGroupAttributes
    .map((id) => attributes.get(id))
    .filter((value) => typeof value === 'number' && value > 0);
  // 子系统的船型限制用 fitsToShipType(1380)，和 canFitShipType 是两套属性
  const fitsToShipType = attributes.get(1380) ?? 0;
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
    fitsToShipType,
    attributes.get(633) ?? 0,
    attributes.get(capitalAttribute) ? 1 : 0,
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
  const [typeID, categoryID] = row;
  // 舰船：能否装旗舰装备（建筑总是可以）；装备：是否旗舰尺寸
  const capital =
    categoryID === 6
      ? (stats[11] ?? 0)
      : categoryID === 65
        ? 1
        : (categoryID === 7 || categoryID === 66) &&
            stats[0] !== 4 &&
            (typeVolume.get(typeID) ?? 0) > CAPITAL_VOLUME
          ? 1
          : 0;
  fittingTypes[i] = [
    ...row,
    ...stats.slice(0, 7),
    familyRoot(row[0]),
    stats[7] ?? 0,
    stats[8] ?? 0,
    stats[9] ?? 0,
    shipFaction.get(row[0]) ?? 0,
    stats[10] ?? 0,
    capital,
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

unpublishedTypes.sort((a, b) => a[0] - b[0]);
fs.writeFileSync(
  UNPUBLISHED_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, types: unpublishedTypes }),
);
console.log(
  `[sde:index] wrote ${UNPUBLISHED_OUT_FILE} (${(fs.statSync(UNPUBLISHED_OUT_FILE).size / 1024).toFixed(1)} KB, ${unpublishedTypes.length} unpublished types)`,
);

// 星系搜索索引：工业计算器的设施选择、跳数排序都要用
const systemsUrl = `${SDE_BASE}/${TENANT}/${info.release}/mapSolarSystems.jsonl`;
console.log(`[sde:index] downloading ${systemsUrl}`);
const systemsResponse = await fetchOk(systemsUrl);

/** @type {[number, string, string, number, number, Record<string, string>?][]} solarSystemID, en, zh, regionID, securityStatus, 其它语言 */
const systems = [];
/** @type {[number, number, number, number][]} solarSystemID, x, y, z（单位 0.001 光年，取整） */
const positions = [];
/** 二维星图布局（只有已知空间有 position2D），单位同上 */
const positions2d = [];
/** [solarSystemID, constellationID, factionID（自身的，没有为 0）] */
const mapSystems = [];
const starIDs = new Set();
let systemCount = 0;
let badSystems = 0;
/** 负安等的已知空间星系（不含虫洞空间），下面按势力归属筛出 NPC 0.0 和 Pochven */
const nullSystems = [];

for await (const record of jsonlRecords(systemsResponse.body, 'mapSolarSystems.jsonl')) {
  if (typeof record.solarSystemID !== 'number' || typeof record.regionID !== 'number') {
    badSystems++;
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
  if (record.solarSystemID < 31_000_000 && record.securityStatus < 0) {
    nullSystems.push(record);
  }
  if (record.starID) starIDs.add(record.starID);
  wormholesCollector.addSystem(record);
  landmarksCollector.addSystem(record);
  mapSystems.push([record.solarSystemID, record.constellationID ?? 0, record.factionID ?? 0]);
  const flat = record.position2D;
  if (record.solarSystemID < 31_000_000 && flat && [flat.x, flat.y].every((v) => typeof v === 'number')) {
    positions2d.push([record.solarSystemID, ...[flat.x, flat.y].map((v) => Math.round((v / METERS_PER_LIGHT_YEAR) * 1000))]);
  }
  const p = record.position;
  if (p && [p.x, p.y, p.z].every((v) => typeof v === 'number')) {
    positions.push([record.solarSystemID, ...[p.x, p.y, p.z].map((v) => Math.round((v / METERS_PER_LIGHT_YEAR) * 1000))]);
  }
  systemCount++;
}

if (badSystems > 0) {
  console.warn(`[sde:index] skipped ${badSystems} systems without solarSystemID or regionID`);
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

// 星系坐标（订单列表的「距离（光年）」列在本地算直线距离）：单位 0.001 光年的整数，约 250 KB
positions.sort((a, b) => a[0] - b[0]);
fs.writeFileSync(
  POSITIONS_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, positions }),
);
console.log(
  `[sde:index] wrote ${POSITIONS_OUT_FILE} (${(fs.statSync(POSITIONS_OUT_FILE).size / 1024).toFixed(1)} KB, ${positions.length} systems)`,
);

// 有势力归属的负安等星系（NPC 0.0、Pochven，架不了跳桥）。星系自己没写 factionID 时按 SDE 的规则沿用星座、星域的
const constellationFaction = new Map();
/** [constellationID, regionID, 各语言名称] */
const constellations = [];
await readJsonl('mapConstellations', (record) => {
  wormholesCollector.addConstellation(record);
  landmarksCollector.addConstellation(record);
  constellations.push([record.constellationID, record.regionID, record.name ?? {}]);
  if (record.factionID) constellationFaction.set(record.constellationID, record.factionID);
});
const regionFaction = new Map();
/** [regionID, 各语言名称] */
const regions = [];
await readJsonl('mapRegions', (record) => {
  wormholesCollector.addRegion(record);
  wormholeSkiesCollector.addRegion(record);
  landmarksCollector.addRegion(record);
  modelsCollector.add('mapRegions', record);
  regions.push([record.regionID, record.name ?? {}]);
  if (record.factionID) regionFaction.set(record.regionID, record.factionID);
});
const npcNull = nullSystems
  .filter((s) => s.factionID || constellationFaction.get(s.constellationID) || regionFaction.get(s.regionID))
  .map((s) => s.solarSystemID)
  .sort((a, b) => a - b);
fs.writeFileSync(NPC_NULL_OUT_FILE, JSON.stringify({ release: info.release, generatedAt, systems: npcNull }));
console.log(`[sde:index] wrote ${NPC_NULL_OUT_FILE} (${npcNull.length} systems)`);

// 星图工具：二维布局、星座/星域名称、势力归属、可跳跃的舰船
positions2d.sort((a, b) => a[0] - b[0]);
fs.writeFileSync(
  POSITIONS_2D_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, positions: positions2d }),
);
// 星系记录里没有列出、要按星系反查的实体（星系内地图用）：虫洞的效应恒星，和直接绕恒星的空间站（扎尔扎克）
/** [solarSystemID, sunID] */
const effectSuns = [];
await readJsonl('mapSecondarySuns', (record) => {
  effectSuns.push([record.solarSystemID, record.sunID]);
  wormholesCollector.addSecondarySun(record); // 虫洞工具也用这张表，只下载一次
});
/** [solarSystemID, stationID] */
const starStations = [];
/** solarSystemID → 空间站（星图的跳跃规划用） */
const systemStations = new Map();
const npcStations = [];
await readJsonl('npcStations', (record) => {
  npcStations.push(record);
  if (!systemStations.has(record.solarSystemID)) systemStations.set(record.solarSystemID, []);
  systemStations.get(record.solarSystemID).push(record.stationID);
  if (starIDs.has(record.orbitID)) starStations.push([record.solarSystemID, record.stationID]);
});
/** [factionID, 各语言名称] */
const factionNames = [];
const militiaFactions = new Set();
await readJsonl('factions', (record) => {
  factionNames.push([record.factionID, record.name ?? {}]);
  if (record.militiaCorporationID) militiaFactions.add(record.factionID);
  wormholesCollector.addFaction(record); // 虫洞工具也用这张表，只下载一次
});
const stationOperations = new Map();
const operationRecords = [];
await readJsonl('stationOperations', (record) => {
  operationRecords.push(record);
  stationOperations.set(record.operationID, record.services ?? []);
});
const corporationFaction = new Map();
const corporationRecords = [];
await readJsonl('npcCorporations', (record) => {
  corporationRecords.push(record);
  variationsCollector.addCorporation(record);
  corporationFaction.set(record.corporationID, record.factionID);
});
/** solarSystemID → 光谱型 */
const systemStar = new Map();
await readJsonl('mapStars', (record) => {
  systemStar.set(record.solarSystemID, sunClass.get(record.typeID) ?? '');
  wormholesCollector.addStar(record); // 虫洞工具也用这张表，只下载一次
});
mapSystems.sort((a, b) => a[0] - b[0]);
jumpShips.sort((a, b) => a[0] - b[0]);
fs.writeFileSync(
  MAP_OUT_FILE,
  JSON.stringify({
    release: info.release,
    generatedAt,
    systems: mapSystems.map(([id, constellationID, factionID]) => [
      id,
      constellationID,
      factionID || constellationFaction.get(constellationID) || 0,
      systemStar.get(id) ?? '',
    ]),
    constellations,
    regions: regions.map(([id, name]) => [id, name, regionFaction.get(id) ?? 0]),
    factions: factionNames,
    jumpShips,
    jumpRangeBonus,
    effectSuns,
    starStations,
    services: countSystemServices({
      stations: npcStations,
      operations: stationOperations,
      corporationFaction,
      militiaFactions,
      security: new Map(systems.map((row) => [row[0], row[4]])),
    }),
    stations: [...systemStations]
      .sort((a, b) => a[0] - b[0])
      .map(([id, stations]) => [id, ...stations.sort((a, b) => a - b)]),
  }),
);
console.log(
  `[sde:index] wrote ${MAP_OUT_FILE} (${(fs.statSync(MAP_OUT_FILE).size / 1024).toFixed(1)} KB, ${positions2d.length} 2D positions, ${jumpShips.length} jump ships)`,
);

// 星图“我的”一组：代理人、违禁品
const tables = { npcCharacters: [], agentsInSpace: [], contrabandTypes: [] };
for (const [name, rows] of Object.entries(tables)) {
  await readJsonl(name, (record) => {
    if (name !== 'npcCharacters' || record.agent) rows.push(record);
  });
}
const characterData = buildMapCharacter({
  characters: tables.npcCharacters,
  agentsInSpace: tables.agentsInSpace,
  stations: npcStations,
  corporationFaction,
  contraband: tables.contrabandTypes,
});
const CHARACTER_OUT_FILE = path.join(OUT_DIR, 'map-character.json');
fs.writeFileSync(
  CHARACTER_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, ...characterData }),
);
console.log(
  `[sde:index] wrote ${CHARACTER_OUT_FILE} (${(fs.statSync(CHARACTER_OUT_FILE).size / 1024).toFixed(1)} KB, ${characterData.agents.length} agent groups, ${characterData.contraband.length} contraband rules)`,
);

// 客户端数据取不到时照常生成其余的：地标改为推算，矿石和残骸沿用上一份
const clientFailed = (what) => (error) => {
  console.warn(`[sde:index] ${what} not read from the client: ${error.message}`);
  return undefined;
};
const client = await openClient(info.buildNumber).catch(clientFailed('files'));
const [landmarkSpots, belts, wreckTable] = client
  ? await Promise.all([
      readLandmarks(client).catch(clientFailed('landmark positions')),
      readBelts(client).catch(clientFailed('belt ores')),
      readWrecks(client).catch(clientFailed('wrecks')),
    ])
  : [];

// 地标在星图画好后下载；星域简介较大，看星系详情时才下载
await readJsonl('landmarks', (record) => landmarksCollector.addLandmark(record));
const { landmarks, regions: regionDescriptions } = landmarksCollector.finish(landmarkSpots);
fs.writeFileSync(
  LANDMARKS_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, landmarks }),
);
fs.writeFileSync(
  REGION_DESCRIPTIONS_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, regions: regionDescriptions }),
);
console.log(
  `[sde:index] wrote ${LANDMARKS_OUT_FILE} (${landmarks.length} landmarks) and ${REGION_DESCRIPTIONS_OUT_FILE} (${regionDescriptions.length} regions)`,
);

// 矿石的两份写 client（客户端版本），不写 release：沿用的旧数据属于更早的版本。没有数据时 client 是 0
const ores = { systems: [], belts: [] };
if (belts) {
  const beltSystems = new Map();
  await readJsonl('mapAsteroidBelts', (record) =>
    beltSystems.set(record.asteroidBeltID, record.solarSystemID),
  );
  Object.assign(ores, oreRows(belts, beltSystems, publishedGroup));
}
for (const [file, key] of [
  [ORE_OUT_FILE, 'systems'],
  [BELTS_OUT_FILE, 'belts'],
]) {
  let content = { client: info.buildNumber, generatedAt, [key]: ores[key] };
  if (!ores[key].length) {
    try {
      content = JSON.parse(fs.readFileSync(path.join(PREVIOUS_DIR, path.basename(file)), 'utf8'));
    } catch {
      content = { client: 0, generatedAt, [key]: [] };
    }
  }
  fs.writeFileSync(file, JSON.stringify(content));
  console.log(
    `[sde:index] wrote ${file} (${(fs.statSync(file).size / 1024).toFixed(1)} KB, client ${content.client}, ${content[key].length} ${key})`,
  );
}

// 虫洞工具：星系等级与效应、虫洞类型、各级效应数值
const wormholes = wormholesCollector.finish();
fs.writeFileSync(
  WORMHOLES_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, ...wormholes }),
);
console.log(
  `[sde:index] wrote ${WORMHOLES_OUT_FILE} (${(fs.statSync(WORMHOLES_OUT_FILE).size / 1024).toFixed(1)} KB, ${wormholes.systems.length} systems, ${wormholes.types.length} wormhole types, ${wormholes.effects.length} effects)`,
);
if (wormholes.systems.length < MIN_WORMHOLE_SYSTEM_COUNT) {
  console.error(
    `[sde:index] wormhole system count ${wormholes.systems.length} < ${MIN_WORMHOLE_SYSTEM_COUNT}, looks like a broken download`,
  );
  process.exit(1);
}

await readJsonl('controlTowerResources', (record) => starbasesCollector.addResources(record));
const starbases = starbasesCollector.finish();
fs.writeFileSync(
  STARBASES_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, ...starbases }),
);
console.log(
  `[sde:index] wrote ${STARBASES_OUT_FILE} (${(fs.statSync(STARBASES_OUT_FILE).size / 1024).toFixed(1)} KB, ${starbases.towers.length} control towers, ${starbases.structures.length} structures)`,
);
// 只警告：游戏以后移除母星时，不应该连累其他索引
if (starbases.towers.length === 0) {
  console.warn('[sde:index] no control towers found, the starbase tool will be empty');
}

// 星门连接图：订单标记在本地算路线和跳数（只存无向边的星系 ID 对）
const gatesUrl = `${SDE_BASE}/${TENANT}/${info.release}/mapStargates.jsonl`;
console.log(`[sde:index] downloading ${gatesUrl}`);
const gatesResponse = await fetchOk(gatesUrl);
const gateEdges = new Map();
/** [星系, 通往的星系, x, y, z]，单位 0.1 AU：估算过门时间要两座星门的真实距离 */
const gatePositions = [];
const TENTH_AU = 14_959_787_070;
let gateCount = 0;
await eachRecord(gatesResponse.body, 'mapStargates.jsonl', (record) => {
  const from = record.solarSystemID;
  const to = record.destination?.solarSystemID;
  if (Number.isInteger(from) && Number.isInteger(to) && from !== to) {
    gateEdges.set(from < to ? `${from}-${to}` : `${to}-${from}`, from < to ? [from, to] : [to, from]);
    gateCount++;
    const { x, y, z } = record.position ?? {};
    if ([x, y, z].every(Number.isFinite)) {
      gatePositions.push([from, to, ...[x, y, z].map((value) => Math.round(value / TENTH_AU))]);
    }
  }
});
fs.writeFileSync(
  GATES_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, edges: [...gateEdges.values()] }),
);
console.log(
  `[sde:index] wrote ${GATES_OUT_FILE} (${(fs.statSync(GATES_OUT_FILE).size / 1024).toFixed(1)} KB, ${gateEdges.size} connections from ${gateCount} gates)`,
);
fs.writeFileSync(
  GATE_POSITIONS_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, gates: gatePositions }),
);
console.log(
  `[sde:index] wrote ${GATE_POSITIONS_OUT_FILE} (${(fs.statSync(GATE_POSITIONS_OUT_FILE).size / 1024).toFixed(1)} KB, ${gatePositions.length} gates)`,
);
if (gateCount < MIN_GATE_COUNT) {
  console.error(`[sde:index] gate count ${gateCount} < ${MIN_GATE_COUNT}, looks like a broken download`);
  process.exit(1);
}

// 代理人工具：全部代理人（名字按语言分开）和史诗任务
const divisions = [];
await readJsonl('npcCorporationDivisions', (record) => divisions.push(record));
const arcRecords = [];
await readJsonl('epicArcs', (record) => arcRecords.push(record));
// missions 有 50 多 MB，只留史诗任务、副本地图和物品奖励用到的
const arcMissions = new Map();
const wantedMissions = arcMissionIDs(arcRecords);
const rewardsCollector = createMissionRewardsCollector();
await readJsonl('missions', (record) => {
  const id = keyOf(record);
  if (wantedMissions.has(id)) arcMissions.set(id, record);
  dungeonsCollector.addMission(record);
  rewardsCollector.addMission(record);
});
const { byLang: agentNames, ...agentData } = buildAgents({
  characters: tables.npcCharacters,
  agentsInSpace: tables.agentsInSpace,
  stations: npcStations,
  corporationFaction,
  divisions,
  edges: [...gateEdges.values()],
  fields: researchFields(searchTypes, skillUsers),
});
const epicArcs = buildEpicArcs(arcRecords, arcMissions);
for (const [name, content] of [
  ['agents.json', agentData],
  ...Object.entries(agentNames).map(([lang, names]) => [`agent-names-${lang}.json`, { names }]),
  ['epic-arcs.json', { arcs: epicArcs }],
]) {
  const file = path.join(OUT_DIR, name);
  fs.writeFileSync(file, JSON.stringify({ release: info.release, generatedAt, ...content }));
  console.log(`[sde:index] wrote ${file} (${(fs.statSync(file).size / 1024).toFixed(1)} KB)`);
}
for (const [what, count, min] of [
  ['agent', agentData.agents.length, MIN_AGENT_COUNT],
  ['agent site', agentData.sites.length, MIN_AGENT_SITE_COUNT],
  ['epic arc', epicArcs.length, MIN_EPIC_ARC_COUNT],
]) {
  if (count < min) {
    console.error(`[sde:index] ${what} count ${count} < ${min}, looks like a broken download`);
    process.exit(1);
  }
}

// 副本地图：清单来自 SDE，房间和摆放物来自客户端。写 client（客户端版本），取不到时和矿石一样沿用上一份，都没有就是 0
// graphics 预览的清单也要用，只下载一次
await readJsonl('graphics', (record) => {
  dungeonsCollector.addGraphic(record);
  wormholeSkiesCollector.addGraphic(record);
  modelsCollector.add('graphics', record);
});
await readJsonl('dungeons', (record) => dungeonsCollector.addDungeon(record));
await readJsonl('archetypes', (record) => dungeonsCollector.addArchetype(record));
const dungeonRooms =
  client &&
  (await readDungeons(client, dungeonsCollector.wanted()).catch(clientFailed('dungeons')));
/** 进场提示的文字；取不到时只少这一样 */
const roomTexts =
  dungeonRooms && (await readMessages(client, dungeonRooms).catch(clientFailed('dungeon messages')));
const dungeons = dungeonRooms && dungeonsCollector.finish(dungeonRooms, roomTexts, titlesOf(spawns));
let dungeonBytes = 0;
for (const [name, content, empty] of [
  ['dungeons.json', dungeons?.list, EMPTY_LIST],
  ...ROOM_FILES.map((name, i) => [name, dungeons?.shards[i], EMPTY_SHARD]),
]) {
  let text = content && JSON.stringify({ client: info.buildNumber, generatedAt, ...content });
  if (!text) {
    try {
      text = fs.readFileSync(path.join(PREVIOUS_DIR, name), 'utf8');
    } catch {
      text = JSON.stringify({ client: 0, generatedAt, ...empty });
    }
  }
  fs.writeFileSync(path.join(OUT_DIR, name), text);
  dungeonBytes += text.length;
}
console.log(
  `[sde:index] wrote dungeons.json and ${ROOM_FILES.length} room files (${(dungeonBytes / 1024).toFixed(1)} KB, ${dungeons ? `${dungeons.list.counts.length} dungeons, client ${info.buildNumber}` : 'kept the previous ones'})`,
);

// 虫洞工具的外观识别：哪个等级、哪个星域是哪张星云，和星云透过虫洞的成品图。图取不到时沿用上一份，都没有就是 0
const wormholeSkies = wormholeSkiesCollector.finish(systems);
const previousViews = {};
for (const [set, name] of Object.entries(VIEW_FILES)) {
  try {
    previousViews[set] = JSON.parse(fs.readFileSync(path.join(PREVIOUS_DIR, name), 'utf8'));
  } catch {
    // 没有上一份
  }
}
const wormholeViews =
  client &&
  (await readViews(
    client,
    wormholeSkies,
    Object.assign({}, ...Object.values(previousViews).map(({ views }) => views)),
  ).catch(clientFailed('wormhole pictures')));
fs.writeFileSync(
  path.join(OUT_DIR, SKIES_FILE),
  JSON.stringify({ release: info.release, generatedAt, ...wormholeSkies }),
);
for (const [set, name] of Object.entries(VIEW_FILES)) {
  const content = wormholeViews
    ? { client: info.buildNumber, views: wormholeViews[set] }
    : (previousViews[set] ?? { client: 0, views: {} });
  const text = JSON.stringify(content);
  fs.writeFileSync(path.join(OUT_DIR, name), text);
  console.log(
    `[sde:index] wrote ${name} (${(text.length / 1024).toFixed(1)} KB, client ${content.client}, ${Object.keys(content.views).length} pictures)`,
  );
}

// 物品页的「获得来源」：哪些任务给这个物品。副本页的链接以刚写好的 dungeons.json 为准
const writtenDungeons = JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'dungeons.json'), 'utf8'));
const missionRewards = rewardsCollector.finish(
  epicArcs,
  new Map(tables.npcCharacters.map((record) => [keyOf(record), record.agent.level])),
  writtenDungeons,
);
const rewardsFile = path.join(OUT_DIR, 'mission-rewards.json');
fs.writeFileSync(rewardsFile, JSON.stringify({ release: info.release, generatedAt, ...missionRewards }));
console.log(
  `[sde:index] wrote ${rewardsFile} (${(fs.statSync(rewardsFile).size / 1024).toFixed(1)} KB, ${missionRewards.missions.length} missions)`,
);
// 副本里的怪的数值，全部来自 SDE
const npcs = npcsCollector.finish();
fs.writeFileSync(
  path.join(OUT_DIR, 'dungeon-npcs.json'),
  JSON.stringify({ release: info.release, generatedAt, ...npcs }),
);
console.log(`[sde:index] wrote dungeon-npcs.json (${Object.keys(npcs.npcs).length} npcs)`);
// 物品页的「获得来源」：哪些副本掉这个物品
const dungeonDrops = buildDungeonDrops(spawns, writtenDungeons, npcs.names);
const dropsText = JSON.stringify({ release: info.release, generatedAt, ...dungeonDrops });
fs.writeFileSync(path.join(OUT_DIR, 'dungeon-drops.json'), dropsText);
console.log(
  `[sde:index] wrote dungeon-drops.json (${(dropsText.length / 1024).toFixed(1)} KB, ${dungeonDrops.dungeons.length} dungeons)`,
);

// 星系行星数量（行星开发工具）：mapPlanets 有 46MB，构建时流式读取
/** `星系:行星序号` → 有专名的行星 */
const planetNames = new Map();
await buildSystemPlanets(info.release, path.join(OUT_DIR, 'system-planets.json'), (record) => {
  if (record.uniqueName) planetNames.set(`${record.solarSystemID}:${record.celestialIndex}`, record.uniqueName);
});

// NPC 军团、势力的各语言名称和空间站名的拼法
const npcNames = await buildNpcNames({
  stations: npcStations,
  operations: operationRecords,
  corporations: corporationRecords,
  factions: factionNames,
  planetNames,
  getMoon: async (id) => (await fetchOk(`${SDE_BASE}/${TENANT}/${info.release}/mapMoons/${id}.json`)).json(),
});
fs.writeFileSync(NPC_NAMES_OUT_FILE, JSON.stringify({ release: info.release, generatedAt, ...npcNames }));
console.log(
  `[sde:index] wrote ${NPC_NAMES_OUT_FILE} (${(fs.statSync(NPC_NAMES_OUT_FILE).size / 1024).toFixed(1)} KB, ${npcNames.stations.length} stations, ${npcNames.corporations.length} corporations)`,
);

// 工具清单索引：采矿 / 采气舰船、反应改装件、矿石分类等“挑哪些物品”的清单，前端据此读取，不再写死
const lists = listsCollector.finish({ marketGroupParent });
fs.writeFileSync(LISTS_OUT_FILE, JSON.stringify({ release: info.release, generatedAt, ...lists }));
console.log(
  `[sde:index] wrote ${LISTS_OUT_FILE} (${(fs.statSync(LISTS_OUT_FILE).size / 1024).toFixed(1)} KB, ${Object.keys(lists.attrs).length} attributes, ${Object.keys(lists.asteroidKinds).length} asteroid groups, ${lists.reactionRigs.length} reaction rigs, ${Object.keys(lists.reactionFormulaKinds).length} reaction formula groups, ${lists.compressedOres.length} compressed ores)`,
);

// 深渊装备 → 可变异成它的原版装备（突变质体的 inputOutputMapping：applicableTypes → resultingType）。
// 同一个深渊装备可由多个突变质体产出，合并去重
/** @type {Record<string, number[]>} */
const abyssalBases = {};
// 深渊装备 → 能产出它的突变质体：质体 typeID、适用的原版装备、每项属性的倍率范围（导出 EFT 突变块要用）
/** @type {Record<string, { id: number, bases: number[], ranges: Record<string, [number, number]> }[]>} */
const mutaplasmids = {};
await readJsonl('dynamicItemAttributes', (record) => {
  const ranges = Object.fromEntries(
    (record.attributeIDs ?? [])
      .filter((entry) => typeof entry.attributeID === 'number')
      .map((entry) => [entry.attributeID, [entry.min, entry.max]]),
  );
  for (const mapping of record.inputOutputMapping ?? []) {
    if (typeof record.typeID === 'number' && typeof mapping.resultingType === 'number') {
      (mutaplasmids[mapping.resultingType] ??= []).push({
        id: record.typeID,
        bases: (mapping.applicableTypes ?? []).filter((id) => typeof id === 'number'),
        ranges,
      });
    }
  }
  for (const mapping of record.inputOutputMapping ?? []) {
    const result = mapping.resultingType;
    if (typeof result !== 'number' || !Array.isArray(mapping.applicableTypes)) {
      continue;
    }
    const list = (abyssalBases[result] ??= []);
    for (const id of mapping.applicableTypes) {
      if (typeof id === 'number' && !list.includes(id)) {
        list.push(id);
      }
    }
  }
});
for (const list of Object.values(abyssalBases)) {
  list.sort((a, b) => a - b);
}

// 舰船列表的帝国子分类：帝国 = 可建角色的种族（races 记录带 skills），
// 对应的势力取该种族舰船里最常见的 factionID，名称用种族名
/** @type {{ factionID: number, name: Record<string, string> }[]} */
const empires = [];
await readJsonl('races', (record) => {
  if (!record.skills || !record.name) return;
  const tally = new Map();
  for (const [typeID, race] of shipRace) {
    const faction = shipFaction.get(typeID);
    if (race === record.raceID && faction) tally.set(faction, (tally.get(faction) ?? 0) + 1);
  }
  const top = [...tally].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  if (top) empires.push({ factionID: top[0], name: record.name });
});

// 制造改装件目录：数值与默认值同 getRigBonuses / getRigFitInfo（src/core/sde/industry.ts）
const allRigRows = buildRigRows(searchTypes, rigAttributes);
const labRigGroups = new Set(LAB_RIG_GROUPS);
const rigRows = allRigRows.filter((row) => !labRigGroups.has(row.groupID));
// 图纸类活动的改装件：同一套属性，单独列
const labRigRows = allRigRows.filter((row) => labRigGroups.has(row.groupID));
fs.writeFileSync(RIGS_OUT_FILE, JSON.stringify({ release: info.release, generatedAt, rigs: rigRows, labRigs: labRigRows }));
console.log(
  `[sde:index] wrote ${RIGS_OUT_FILE} (${(fs.statSync(RIGS_OUT_FILE).size / 1024).toFixed(1)} KB, ${rigRows.length} manufacturing rigs, ${labRigRows.length} lab rigs)`,
);

// 装配索引：只含舰船/装备/弹药/技能/无人机/增效剂/子系统/改装件
fittingTypes.sort((a, b) => a[0] - b[0]);
fs.writeFileSync(
  FITTING_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, types: fittingTypes, abyssalBases, mutaplasmids, empires }),
);
const fittingSizeKb = (fs.statSync(FITTING_OUT_FILE).size / 1024).toFixed(1);
console.log(
  `[sde:index] wrote ${FITTING_OUT_FILE} (${fittingSizeKb} KB, ${fittingTypes.length} fitting types)`,
);

// 关系索引：弹药 = 组在某个武器的可用弹药组里的已发布物品
const usedChargeGroups = new Set(chargeUse.flatMap((row) => row.slice(2)));
/** [typeID, groupID, chargeSize] */
const charges = [];
for (const [typeID, groupID] of publishedGroup) {
  if (usedChargeGroups.has(groupID)) {
    charges.push([typeID, groupID, chargeSizes.get(typeID) ?? 0]);
  }
}
charges.sort((a, b) => a[0] - b[0]);
chargeUse.sort((a, b) => a[0] - b[0]);
fs.writeFileSync(
  RELATIONS_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, skillUsers, chargeUse, charges, portions: refining.portions }),
);
console.log(
  `[sde:index] wrote ${RELATIONS_OUT_FILE} (${(fs.statSync(RELATIONS_OUT_FILE).size / 1024).toFixed(1)} KB, ${Object.keys(skillUsers).length} skills, ${chargeUse.length} weapons, ${charges.length} charges)`,
);

// 标签标记：详情页据此决定是否显示「被使用 / 配合使用 / 工业」标签，避免每个物品都去下载蓝图整表和关系索引
const blueprintsUrl = `${SDE_BASE}/${TENANT}/${info.release}/blueprints.jsonl`;
console.log(`[sde:index] downloading ${blueprintsUrl}`);
const blueprintsResponse = await fetchOk(blueprintsUrl);
const manufacturingProducts = new Set();
const reactionProducts = new Set();
const blueprintMaterials = new Set();
await eachRecord(blueprintsResponse.body, 'blueprints.jsonl', (record) => {
  variationsCollector.addBlueprint(record);
  for (const product of record.activities?.manufacturing?.products ?? []) {
    manufacturingProducts.add(product.typeID);
  }
  for (const product of record.activities?.reaction?.products ?? []) {
    reactionProducts.add(product.typeID);
  }
  for (const activity of ['manufacturing', 'reaction', 'invention']) {
    for (const material of record.activities?.[activity]?.materials ?? []) {
      blueprintMaterials.add(material.typeID);
    }
  }
});
const typeFlags = computeTypeFlags({
  skillUsers,
  chargeUse,
  charges,
  fittingRows: fittingTypes,
  materialIDs: blueprintMaterials,
  manufacturing: manufacturingProducts,
  reaction: reactionProducts,
  refinedFrom: refining.materialIDs,
  refinesInto: refining.sourceIDs,
  npcTraded: variationsCollector.traded(),
  missionReward: missionRewards.missions.flatMap(([, items]) => items.map(([typeID]) => typeID)),
  dungeonDrop: droppedTypes(dungeonDrops),
});
fs.writeFileSync(
  TYPE_FLAGS_OUT_FILE,
  JSON.stringify({ release: info.release, generatedAt, ...typeFlags }),
);
console.log(
  `[sde:index] wrote ${TYPE_FLAGS_OUT_FILE} (${typeFlags.manufacturing.length} manufacturing, ${typeFlags.reaction.length} reaction, ${typeFlags.usedBy.length} usedBy, ${typeFlags.usedWith.length} usedWith, ${typeFlags.refinedFrom.length} refinedFrom, ${typeFlags.refinesInto.length} refinesInto, ${typeFlags.npcTraded.length} npcTraded, ${typeFlags.missionReward.length} missionReward, ${typeFlags.dungeonDrop.length} dungeonDrop)`,
);

// 变种家族、元组名称、蓝图有没有原版和拷贝的依据
await readJsonl('metaGroups', (record) => variationsCollector.addMetaGroup(record));
const variations = variationsCollector.finish();
fs.writeFileSync(VARIATIONS_OUT_FILE, JSON.stringify({ release: info.release, generatedAt, ...variations }));
console.log(
  `[sde:index] wrote ${VARIATIONS_OUT_FILE} (${(fs.statSync(VARIATIONS_OUT_FILE).size / 1024).toFixed(1)} KB, ${variations.families.length} families, ${variations.blueprints.length} blueprints)`,
);

// 3D 预览：哪些物品有模型，用哪几份配方
for (const name of MODEL_LIST_TABLES.filter((table) => table !== 'graphics')) {
  await readJsonl(name, (record) => modelsCollector.add(name, record));
}
let previousWrecks;
if (!wreckTable) {
  try {
    const file = path.join(PREVIOUS_DIR, path.basename(MODEL_RECIPES_OUT_FILE));
    previousWrecks = wrecksIn(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    // 没有上一份：都没有残骸
  }
}
const modelLists = modelsCollector.finish({ wreckTable, previousWrecks });
for (const [file, content] of [
  [MODEL_TYPES_OUT_FILE, modelLists.types],
  [MODEL_RECIPES_OUT_FILE, modelLists.recipes],
]) {
  fs.writeFileSync(file, JSON.stringify({ release: info.release, generatedAt, ...content }));
  console.log(`[sde:index] wrote ${file} (${(fs.statSync(file).size / 1024).toFixed(1)} KB)`);
}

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
