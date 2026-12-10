/**
 * 工业数据的唯一入口：页面只能从这里取工业数据。
 *
 * - SDE 部分（蓝图、星系搜索、建筑/改装件/技能加成）来自 `@/api/sde/industry`；
 * - ESI 部分（各星系成本指数）来自 `@/api/esi/industry`，按 `expires` 在内存里缓存。
 */

export {
  getBlueprint,
  getBlueprintByProduct,
  getEngineeringBonuses,
  getRigBonuses,
  getRigFitInfo,
  getStructureRigSlots,
  type RigFitInfo,
  type StructureRigSlots,
  getReactionRigBonuses,
  getReactionStructureTime,
  type ReactionRigAttributes,
  getSkillBonus,
  getSystemRow,
  loadSystemsIndex,
  searchSystems,
  systemRowName,
  type BlueprintRef,
  type EngineeringBonuses,
  type RigBonuses,
} from '@/core/sde/industry';

export type {
  BlueprintActivity,
  SdeBlueprint,
  SdeBlueprintActivity,
  SdeBlueprintMaterial,
  SdeBlueprintProduct,
  SdeBlueprintSkill,
  SdeSystemSearchIndex,
  SdeSystemSearchRow,
} from '@/core/sde/types';

export { fetchIndustrySystems as getIndustrySystems, type SystemCostIndices } from '@/core/esi/industry';
