/**
 * 哪些物品有模型，用哪份船体、势力、种族配方。数据来自 SDE 的 types、groups、graphics。纯函数。
 */

import { missileFile } from './missiles.mjs';
import { NPC_CATEGORY, WRECK_GROUP } from './wrecks.mjs';

/** SDE 里写的是 .red，客户端里是编译好的 .black。命中效果（弹药写的是这个）不算 */
export const turretFile = (file) =>
  /^res:\/dx9\/model\/turret\/.*\.red$/i.test(file ?? '') && !/_impact[_.]/i.test(file)
    ? file.toLowerCase().replace(/\.red$/, '')
    : undefined;

export const MODEL_TABLES = ['types', 'groups', 'graphics'];

/**
 * 物品分类：舰船、探针、无人机、可部署设备、星城部署装置、子系统、主权建筑、轨道设施、玩家建筑、铁骑舰载机
 */
const CATEGORIES = new Set([6, 8, 18, 22, 23, 32, 40, 46, 65, 87]);
/** 没有发布也要的：地图里看得到的星门、NPC 空间站，残骸，失灵的星门（Disrupted Gate） */
const UNPUBLISHED_GROUPS = new Set([10, 15, WRECK_GROUP, 4081]);
/** 装备和建筑装备：只有炮台、发射器这类装在外面的才有模型 */
const MODULES = new Set([7, 66]);
/** 弹药：只有导弹、炸弹这类有弹体 */
const CHARGES = 8;
const SUBSYSTEMS = 32;
/** 能跃迁的分类：舰船、铁骑舰载机 */
const WARPING = new Set([6, 87]);

/** 势力 → 信息窗口背景 `showinfo_background_<名称>_01a` 的名称 */
const FACTION_BACKDROPS = {
  500001: 'caldari',
  500002: 'minmatar',
  500003: 'amarr',
  500004: 'gallente',
  500005: 'jove',
  500006: 'concord',
  500007: 'ammatar',
  500008: 'khanid',
  500009: 'syndicate',
  500010: 'guristas',
  500011: 'angel',
  500012: 'bloodraider',
  500013: 'interbus',
  500014: 'ore',
  500015: 'thukker',
  500016: 'soe',
  500017: 'soct',
  500018: 'morduslegion',
  500019: 'sansha',
  500020: 'serpentis',
  500026: 'triglavian',
  500027: 'edencom',
  500029: 'deathless',
};
const RACE_BACKDROPS = { 1: 'caldari', 2: 'minmatar', 4: 'amarr', 8: 'gallente' };

/** NPC 多数没写势力，写的种族也不准（天使写的是米玛塔尔），按它的势力配方和种族配方取 */
const NPC_FACTION_BACKDROPS = {
  guristas: 'guristas',
  angelbase: 'angel',
  darkangel: 'angel',
  bloodraider: 'bloodraider',
  serpentis: 'serpentis',
  ammatar: 'ammatar',
  khanid: 'khanid',
  khanidinnovation: 'khanid',
  thukker: 'thukker',
  thukkermix: 'thukker',
  'upwell-edencom': 'edencom',
  drifter: 'none',
  eom: 'none',
  disciplesofpurity: 'none',
  ashesofturnur: 'none',
  npe: 'none',
};
const NPC_RACE_BACKDROPS = {
  ...Object.fromEntries(
    [
      'amarr',
      'caldari',
      'gallente',
      'minmatar',
      'angel',
      'sansha',
      'concord',
      'ore',
      'soe',
      'soct',
      'triglavian',
      'jove',
      'deathless',
    ].map((name) => [name, name]),
  ),
  mordu: 'morduslegion',
};
const npcBackdrop = ({ factionID }, { sofFactionName, sofRaceName }) => {
  const faction = sofFactionName.toLowerCase();
  return (
    FACTION_BACKDROPS[factionID] ??
    (faction.endsWith('infested') ? 'none' : undefined) ??
    NPC_FACTION_BACKDROPS[faction] ??
    NPC_RACE_BACKDROPS[sofRaceName.toLowerCase()] ??
    'none'
  );
};

/** `asc1_t3_s2v3`：船体 asc1_t3 的第 2 个子系统位、第 3 种外形 */
const SUBSYSTEM_HULL = /^(.+)_s([1-4])v([1-9])$/;

/** @returns typeID → 配方名称；三级战略巡洋舰另有 `slots`：四个子系统位各有哪几种 */
export function buildModels({ types, groups, graphics }) {
  const groupByID = new Map(groups.map((row) => [row.groupID, row]));
  const graphicByID = new Map(graphics.map((row) => [row.graphicID, row]));
  const models = new Map();
  const slots = new Map();
  for (const type of types) {
    const group = groupByID.get(type.groupID);
    const graphic = graphicByID.get(type.graphicID);
    const turret = MODULES.has(group?.categoryID) && turretFile(graphic?.graphicFile);
    const missile = group?.categoryID === CHARGES && missileFile(graphic?.graphicFile);
    if (type.published && (turret || missile)) {
      models.set(type.typeID, {
        ...(turret ? { turret } : { missile }),
        hull: '',
        faction: graphic.sofFactionName ?? '',
        race: graphic.sofRaceName ?? 'generic',
        backdrop: 'none',
        name: type.name,
      });
      continue;
    }
    const npc = group?.categoryID === NPC_CATEGORY;
    const listed = npc || (type.published && CATEGORIES.has(group?.categoryID));
    if (!listed && !UNPUBLISHED_GROUPS.has(type.groupID)) continue;
    if (!graphic?.sofHullName || !graphic.sofFactionName || !graphic.sofRaceName) continue;
    models.set(type.typeID, {
      hull: graphic.sofHullName,
      faction: graphic.sofFactionName,
      race: graphic.sofRaceName,
      set: graphic.sofMaterialSetID,
      backdrop: npc
        ? npcBackdrop(type, graphic)
        : (FACTION_BACKDROPS[type.factionID] ?? RACE_BACKDROPS[type.raceID] ?? 'none'),
      name: type.name,
      ...(WARPING.has(group?.categoryID) && { warps: true }),
      ...(npc && { npc: true }),
    });
    const [, hull, slot, variant] = SUBSYSTEM_HULL.exec(graphic.sofHullName) ?? [];
    if (group.categoryID !== SUBSYSTEMS || !hull) continue;
    if (!slots.has(hull)) slots.set(hull, []);
    const list = slots.get(hull);
    list[slot - 1] ??= { name: group.name, options: [] };
    list[slot - 1].options.push({ id: type.typeID, variant: Number(variant), name: type.name });
  }
  for (const model of models.values()) {
    const list = slots.get(model.hull);
    if (list?.filter(Boolean).length === 4) model.slots = list;
  }
  return models;
}
