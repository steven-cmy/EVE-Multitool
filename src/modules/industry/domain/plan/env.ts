/**
 * 计划的计算环境：把「设施 + 角色技能 + 价格表」折成几个纯函数，
 * resolve / chain / optimize 只通过它调用各工具已有的纯函数（computeManufacturing、computeReaction、
 * computeInvention、singleRunCopy），不在计划层另起取整或公式。
 */
import { SCIENCE_SKILL, type SecurityClass } from '@/modules/industry/domain/blueprints/science';
import { copyTimeFactor, copyingBaseTimeSeconds, singleRunCopy } from '@/modules/industry/domain/jobs/copying/copying';
import { inventionTimeFactor } from '@/modules/industry/domain/jobs/invention/invention';
import {
  REACTION_SKILL,
  computeReaction,
  type ReactionParams,
  type ReactionRecipe,
  type ReactionRigBonus,
} from '@/modules/industry/domain/jobs/reaction/reaction';
import {
  ADVANCED_INDUSTRY_SKILL_TYPE_ID,
  ALPHA_TAX,
  INDUSTRY_SKILL_TYPE_ID,
  SCC_SURCHARGE,
} from '../constants';
import { computeInvention, type Decryptor, type InventionSkills } from '../invention';
import {
  computeManufacturing,
  estimatedItemValue,
  requiredSkillTimeFactor,
  type BaseMaterial,
  type RigFactorsInput,
} from '../manufacturing';
import type { RigProduct } from '../rigs';
import type { InventionSource, Recipe } from './types';

export interface JobCalc {
  materials: BaseMaterial[];
  timeSeconds: number;
  jobCost: number;
  eiv: number;
}

export interface InventionCalc {
  probability: number;
  /** 出图的流程数 */
  runs: number;
  me: number;
  te: number;
  /** 一次发明尝试的任务费（不含数据核心 / 解码器 / T1 蓝图） */
  jobFee: number;
  inventionSeconds: number;
  /** 每次尝试的精确秒数（不取整）：多次尝试的耗时按它乘完再取整一次 */
  inventionSecondsExact?: number;
}

export interface CopyCalc {
  fee: number;
  seconds: number;
  /** 拷 1 份 1 流程的精确秒数（不取整） */
  secondsExact?: number;
}

export interface PlanEnv {
  /** 单个任务：材料按任务取整，时间按任务取整到秒，任务费不取整 */
  runJob(recipe: Recipe, runs: number, me: number, te: number): JobCalc;
  /** 反应不能在高安运行 */
  reactionBlocked: boolean;
  /** 用户设的每任务最长秒数（0 / 缺省 = 不限，只受蓝图与 30 天限制） */
  maxJobSeconds?: number;
  invention(source: InventionSource, decryptor?: Decryptor): InventionCalc;
  /** 拷一份 1 流程的 T1 蓝图拷贝 */
  copyOne(source: Pick<InventionSource, 'copySeconds' | 't1Materials'>): CopyCalc;
  /** 角色技能等级（给发明成功率等用） */
  level(skillID: number | undefined): number;
}

export interface FacilityCosts {
  costIndex: number;
  facilityTax: number;
  alpha: boolean;
  /** Exordium 工业税率，缺省 0 */
  exordiumTax?: number;
}

export interface EnvParams {
  maxJobSeconds?: number;
  level: (skillID: number | undefined) => number;
  adjustedPrices: Map<number, number>;
  manufacturing: FacilityCosts & {
    materialBonus: number;
    costBonus: number;
    timeBonus: number;
    industryPerLevel: number;
    advancedIndustryPerLevel: number;
    rigFactors: (product: RigProduct | undefined) => RigFactorsInput;
  };
  reaction: {
    structureTime: number;
    rigs: readonly ReactionRigBonus[];
    security: SecurityClass;
    costIndex: number;
    facilityTax: number;
    skillPercentPerLevel?: number;
    /** 反应只能在低安 / 零安运行 */
    blocked: boolean;
  };
  invention: FacilityCosts & { costBonus: number; timeBonus: number };
  copying: FacilityCosts & {
    costBonus: number;
    timeBonus: number;
    rigTimePercent: number;
    security: SecurityClass;
  };
}

const toReactionRecipe = (recipe: Recipe): ReactionRecipe => ({
  blueprintTypeID: recipe.blueprintTypeID,
  productTypeID: recipe.productTypeID,
  outputQuantity: recipe.outputQuantity,
  baseTimeSeconds: recipe.baseTimeSeconds,
  materials: recipe.materials,
  kind: recipe.reactionKind,
  maxProductionLimit: recipe.maxProductionLimit,
});

export function buildEnv(params: EnvParams): PlanEnv {
  const { level, adjustedPrices } = params;
  const mfg = params.manufacturing;
  const reaction = params.reaction;

  const reactionParams: ReactionParams = {
    reactionsLevel: level(REACTION_SKILL.reactions),
    skillPercentPerLevel: reaction.skillPercentPerLevel,
    structureTime: reaction.structureTime,
    rigs: reaction.rigs,
    security: reaction.security,
    costIndex: reaction.costIndex,
    facilityTax: reaction.facilityTax,
    sccSurcharge: SCC_SURCHARGE,
    adjustedPrices,
  };

  const inventionSkills = (source: InventionSource): InventionSkills => ({
    encryption: level(source.skills.encryption),
    science1: level(source.skills.sciences[0]),
    science2: level(source.skills.sciences[1]),
  });

  return {
    reactionBlocked: reaction.blocked,
    maxJobSeconds: params.maxJobSeconds,
    level,
    runJob(recipe, runs, me, te) {
      if (recipe.kind === 'planetary') {
        const materials = recipe.materials.map(({ typeID, quantity }) => ({ typeID, quantity: quantity * runs }));
        return { materials, timeSeconds: 0, jobCost: (recipe.feePerRun ?? 0) * runs, eiv: 0 };
      }
      if (recipe.kind === 'reaction') {
        const result = computeReaction(toReactionRecipe(recipe), runs, reactionParams);
        return {
          materials: result.materials,
          timeSeconds: result.timeSeconds,
          jobCost: result.jobCost,
          eiv: result.eiv,
        };
      }
      const result = computeManufacturing({
        baseMaterials: recipe.materials,
        runs,
        me,
        te,
        baseTimeSeconds: recipe.baseTimeSeconds,
        materialBonus: mfg.materialBonus,
        costBonus: mfg.costBonus,
        timeBonus: mfg.timeBonus,
        rigs: mfg.rigFactors(recipe.rigProduct),
        skills: {
          industry: level(INDUSTRY_SKILL_TYPE_ID),
          advancedIndustry: level(ADVANCED_INDUSTRY_SKILL_TYPE_ID),
          industryPerLevel: mfg.industryPerLevel,
          advancedIndustryPerLevel: mfg.advancedIndustryPerLevel,
          requiredFactor: requiredSkillTimeFactor(recipe.requiredSkills, level),
        },
        facilityTax: mfg.facilityTax,
        sccSurcharge: SCC_SURCHARGE,
        alphaTax: ALPHA_TAX,
        alpha: mfg.alpha,
        exordiumTax: mfg.exordiumTax,
        costIndex: mfg.costIndex,
        adjustedPrices,
      });
      return {
        materials: result.materials,
        timeSeconds: result.timeSeconds,
        jobCost: result.jobCost,
        eiv: result.eiv,
      };
    },
    invention(source, decryptor) {
      const inv = params.invention;
      const result = computeInvention({
        baseProbability: source.baseProbability,
        baseRuns: source.baseRuns,
        skills: inventionSkills(source),
        decryptor,
        eiv: estimatedItemValue(source.productMaterials, 1, adjustedPrices),
        costIndex: inv.costIndex,
        costBonus: inv.costBonus,
        facilityTax: inv.facilityTax,
        sccSurcharge: SCC_SURCHARGE,
        alphaTax: ALPHA_TAX,
        alpha: inv.alpha,
        exordiumTax: inv.exordiumTax,
      });
      return {
        probability: result.probability,
        runs: result.runs,
        me: result.me,
        te: result.te,
        jobFee: result.attemptCost,
        inventionSeconds: Math.round(
          source.inventionSeconds * inventionTimeFactor(level(SCIENCE_SKILL.advancedIndustry), inv.timeBonus),
        ),
        inventionSecondsExact:
          source.inventionSeconds * inventionTimeFactor(level(SCIENCE_SKILL.advancedIndustry), inv.timeBonus),
      };
    },
    copyOne(source) {
      const copy = params.copying;
      const timeFactor = copyTimeFactor({
        science: level(SCIENCE_SKILL.science),
        advancedIndustry: level(SCIENCE_SKILL.advancedIndustry),
        structureTime: copy.timeBonus,
        rigTimePercent: copy.rigTimePercent,
        security: copy.security,
      });
      const single = singleRunCopy({
        sdeSeconds: source.copySeconds,
        timeFactor,
        eiv: estimatedItemValue(source.t1Materials, 1, adjustedPrices),
        costIndex: copy.costIndex,
        costBonus: copy.costBonus,
        facilityTax: copy.facilityTax,
        sccSurcharge: SCC_SURCHARGE,
        alphaTax: ALPHA_TAX,
        alpha: copy.alpha,
      });
      return { ...single, secondsExact: copyingBaseTimeSeconds(source.copySeconds, 1, 1) * timeFactor };
    },
  };
}
