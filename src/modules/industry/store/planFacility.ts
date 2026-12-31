/**
 * 把一个设施档案读成计算要用的数据（SDE 的建筑 / 改装件加成、星系安等、ESI 的成本指数）。
 * 同一个档案内容只读一次（按内容缓存），改装件和建筑加成读不到时用后备值。
 */
import {
  getEngineeringBonuses,
  getIndustrySystems,
  getReactionRigBonuses,
  getReactionStructureTime,
  getSystemRow,
} from '@/core/industry';
import { labRigFactors } from '@/modules/industry/domain/blueprints/labRigs';
import { loadLabRigCatalog, loadManufacturingRigCatalog } from '@/modules/industry/store/rigCatalog';
import { ensureReactionRigDefs } from '@/modules/industry/store/useReactionRigDefs';
import {
  SCIENCE_STRUCTURE_TYPE_IDS,
  STRUCTURE_SCIENCE_BONUS,
  securityClassOf,
  type SecurityClass,
} from '@/modules/industry/domain/blueprints/science';
import { FACILITY_TAX_NPC_DEFAULT, STRUCTURE_TYPE_IDS, exordiumTaxOf, type StructureKind } from '@/modules/industry/domain/constants';
import type { ManufacturingRigBonus } from '@/modules/industry/domain/rigs';
import type { Activity, FacilityProfile } from '@/modules/industry/domain/plan/types';
import {
  REACTION_FALLBACK,
  REACTION_STRUCTURE_TYPE_IDS,
  fallbackRigBonus,
  type ReactionRigBonus,
  type ReactionStructure,
} from '@/modules/industry/domain/jobs/reaction/reaction';

export interface LoadedFacility {
  activity: Activity;
  /** 制造：材料 / 费用 / 时间；科研（发明、拷贝）只用费用和时间 */
  bonuses: { material: number; cost: number; time: number };
  manufacturingRigs: ManufacturingRigBonus[];
  reactionRigs: ReactionRigBonus[];
  reactionStructureTime: number;
  securityStatus: number;
  security: SecurityClass;
  /** 该活动的成本指数（ESI 没有这个星系 / 活动时为 0） */
  costIndex: number;
  tax: number;
  /** Exordium 工业税率，其他星系为 0 */
  exordiumTax: number;
  /** 档案的建筑类型与活动不匹配（反应要 Athanor / Tatara，其他要 NPC / Raitaru / Azbel / Sotiyo） */
  mismatch: boolean;
  systemFound: boolean;
}

const ESI_ACTIVITY: Record<Activity, string> = {
  manufacturing: 'manufacturing',
  reaction: 'reaction',
  invention: 'invention',
  copying: 'copying',
};

const cache = new Map<string, Promise<LoadedFacility>>();

const isReactionStructure = (structure: string): structure is ReactionStructure =>
  structure === 'athanor' || structure === 'tatara';

const loadUncached = async (facility: FacilityProfile, activity: Activity): Promise<LoadedFacility> => {
  const reactionStructure = isReactionStructure(facility.structure);
  const mismatch = activity === 'reaction' ? !reactionStructure : reactionStructure;
  const row = await getSystemRow(facility.systemID).catch(() => undefined);
  const securityStatus = row?.[4] ?? (activity === 'reaction' ? 0 : 1);
  const security = securityClassOf(securityStatus);
  const indices = await getIndustrySystems()
    .then((all) => all.get(facility.systemID))
    .catch(() => undefined);

  let bonuses = { material: 1, cost: 1, time: 1 };
  let reactionStructureTime = 1;
  const manufacturingRigs: ManufacturingRigBonus[] = [];
  const reactionRigs: ReactionRigBonus[] = [];

  if (activity === 'reaction') {
    if (reactionStructure) {
      reactionStructureTime = REACTION_FALLBACK.structureTime[facility.structure as ReactionStructure];
      const value = await getReactionStructureTime(REACTION_STRUCTURE_TYPE_IDS[facility.structure as ReactionStructure]).catch(
        () => undefined,
      );
      if (value !== undefined) reactionStructureTime = value;
    }
    for (const id of facility.rigs) {
      const def = (await ensureReactionRigDefs()).find((entry) => entry.typeID === id);
      if (!def) continue;
      const attrs = await getReactionRigBonuses(id).catch(() => undefined);
      reactionRigs.push(attrs ? { typeID: id, kinds: def.kinds, ...attrs } : fallbackRigBonus(def));
    }
  } else if (!reactionStructure) {
    const kind = facility.structure as StructureKind;
    if (activity === 'manufacturing') {
      const typeID = STRUCTURE_TYPE_IDS[kind];
      if (typeID) bonuses = await getEngineeringBonuses(typeID).catch(() => bonuses);
      // 改装件数值来自构建时生成的目录，不逐个请求 SDE
      const rigCatalog = facility.rigs.length > 0 ? await loadManufacturingRigCatalog() : undefined;
      for (const id of facility.rigs) {
        const rig = rigCatalog?.get(id);
        if (rig) {
          const { materialPercent, timePercent, costPercent, hiSec, lowSec, nullSec } = rig;
          manufacturingRigs.push({
            typeID: id,
            groupID: rig.groupID,
            materialPercent,
            timePercent,
            costPercent,
            hiSec,
            lowSec,
            nullSec,
          });
        }
      }
    } else if (kind === 'npc') {
      bonuses = { material: 1, ...STRUCTURE_SCIENCE_BONUS.npc };
    } else {
      const fallback = STRUCTURE_SCIENCE_BONUS[kind];
      const value = await getEngineeringBonuses(SCIENCE_STRUCTURE_TYPE_IDS[kind]).catch(() => undefined);
      bonuses = { material: 1, cost: value?.cost ?? fallback.cost, time: value?.time ?? fallback.time };
    }
    if (activity !== 'manufacturing' && facility.rigs.length > 0) {
      const labRigs = await loadLabRigCatalog();
      const factors = labRigFactors(facility.rigs.flatMap((id) => labRigs.get(id) ?? []), activity, security);
      bonuses = { material: 1, cost: bonuses.cost * factors.cost, time: bonuses.time * factors.time };
    }
  }

  return {
    activity,
    bonuses,
    manufacturingRigs,
    reactionRigs,
    reactionStructureTime,
    securityStatus,
    security,
    costIndex: indices?.[ESI_ACTIVITY[activity]] ?? 0,
    tax: facility.taxByActivity[activity] ?? FACILITY_TAX_NPC_DEFAULT,
    exordiumTax: exordiumTaxOf(activity, row?.[3]),
    mismatch,
    systemFound: !!row,
  };
};

/** 缓存按档案内容（不含名称）和活动分；成本指数由 ESI 层按 expires 缓存，这里只缓存一次读取的结果 */
export function loadFacility(facility: FacilityProfile, activity: Activity): Promise<LoadedFacility> {
  const key = JSON.stringify([activity, facility.structure, facility.systemID, facility.rigs, facility.taxByActivity[activity]]);
  let promise = cache.get(key);
  if (!promise) {
    promise = loadUncached(facility, activity).catch((error) => {
      cache.delete(key);
      throw error;
    });
    cache.set(key, promise);
    // 成本指数每小时一变：缓存 30 分钟
    setTimeout(() => cache.delete(key), 30 * 60_000);
  }
  return promise;
}
