/**
 * 计划测试用的假世界：构造的假蓝图 + 固定价格，不触网。
 *
 *  34 Tritanium / 35 Pyerite / 36 Mexallon：原料（无配方，只能买）
 *  100 Component：制造，每流程产 25 个，基础材料 4 Trit + 2 Pyerite
 *  101 Widget：制造，每流程 1 个，基础材料 1 Component + 2 Trit
 *  102 Ship：制造，每流程 1 个，基础材料 3 Component + 2 Widget + 100 Trit
 *  200 Gas / 201 Polymer（反应，每流程 100 个，基础 50 Gas）/ 103 Booster（制造，1 Polymer + 5 Trit）
 *  300 Frigate T2：制造（蓝图 5001），由 T1 蓝图 5002 发明（基础概率 0.3，每次出图 10 流程，数据核心 4001×2 + 4002×1）
 */
import type { Recipe, RecipeBook } from '../types';
import { buildEnv, type EnvParams } from '../env';

export const T = {
  trit: 34,
  pye: 35,
  mex: 36,
  component: 100,
  widget: 101,
  ship: 102,
  booster: 103,
  gas: 200,
  polymer: 201,
  frigate: 300,
  coreA: 4001,
  coreB: 4002,
  decryptor: 5100,
} as const;

const mfg = (
  productTypeID: number,
  blueprintTypeID: number,
  outputQuantity: number,
  materials: [number, number][],
  extra: Partial<Recipe> = {},
): Recipe => ({
  kind: 'manufacturing',
  blueprintTypeID,
  productTypeID,
  outputQuantity,
  baseTimeSeconds: 600,
  materials: materials.map(([typeID, quantity]) => ({ typeID, quantity })),
  maxProductionLimit: 1000,
  ...extra,
});

export const fakeBook = (): RecipeBook =>
  new Map<number, Recipe>([
    [T.component, mfg(T.component, 1100, 25, [[T.trit, 4], [T.pye, 2]])],
    [T.widget, mfg(T.widget, 1101, 1, [[T.component, 1], [T.trit, 2]])],
    [T.ship, mfg(T.ship, 1102, 1, [[T.component, 3], [T.widget, 2], [T.trit, 100]])],
    [T.booster, mfg(T.booster, 1103, 1, [[T.polymer, 1], [T.trit, 5]])],
    [
      T.polymer,
      {
        kind: 'reaction',
        blueprintTypeID: 2201,
        productTypeID: T.polymer,
        outputQuantity: 100,
        baseTimeSeconds: 10800,
        materials: [{ typeID: T.gas, quantity: 50 }],
        maxProductionLimit: 1000,
        reactionKind: 'hybrid',
      },
    ],
    [
      T.frigate,
      mfg(T.frigate, 5001, 1, [[T.trit, 1000], [T.mex, 100]], {
        invention: {
          t1BlueprintTypeID: 5002,
          t2BlueprintTypeID: 5001,
          baseProbability: 0.3,
          baseRuns: 10,
          datacores: [
            { typeID: T.coreA, quantity: 2 },
            { typeID: T.coreB, quantity: 1 },
          ],
          inventionSeconds: 3600,
          copySeconds: 1200,
          t1Materials: [{ typeID: T.trit, quantity: 400 }],
          productMaterials: [
            { typeID: T.trit, quantity: 1000 },
            { typeID: T.mex, quantity: 100 },
          ],
          skills: { encryption: 21790, sciences: [3402, 3403] },
        },
      }),
    ],
  ]);

export const fakeParams = (overrides: Partial<EnvParams> = {}): EnvParams => ({
  level: () => 5,
  adjustedPrices: new Map([
    [T.trit, 5],
    [T.pye, 10],
    [T.mex, 80],
    [T.gas, 20],
    [T.component, 300],
    [T.polymer, 500],
  ]),
  manufacturing: {
    materialBonus: 1,
    costBonus: 1,
    timeBonus: 1,
    industryPerLevel: -4,
    advancedIndustryPerLevel: -3,
    rigFactors: () => ({ material: 1, time: 1, cost: 1 }),
    costIndex: 0.02,
    facilityTax: 0.0025,
    alpha: false,
  },
  reaction: {
    structureTime: 1,
    rigs: [],
    security: 'null',
    costIndex: 0.03,
    facilityTax: 0.025,
    blocked: false,
  },
  invention: { costIndex: 0.01, costBonus: 1, facilityTax: 0.0025, alpha: false, timeBonus: 1 },
  copying: {
    costIndex: 0.01,
    costBonus: 1,
    facilityTax: 0.0025,
    alpha: false,
    timeBonus: 1,
    rigTimePercent: 0,
    security: 'hi',
  },
  ...overrides,
});

export const fakeEnv = (overrides: Partial<EnvParams> = {}) => buildEnv(fakeParams(overrides));

/** 固定价格（买价） */
export const fakePrices = (): Map<number, number> =>
  new Map<number, number>([
    [T.trit, 6],
    [T.pye, 12],
    [T.mex, 90],
    [T.gas, 25],
    [T.component, 400],
    [T.widget, 900],
    [T.ship, 100_000],
    [T.polymer, 600],
    [T.booster, 2_000],
    [T.frigate, 500_000],
    [T.coreA, 20_000],
    [T.coreB, 30_000],
    [T.decryptor, 100_000],
  ]);
