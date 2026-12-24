/**
 * T2 发明链：每张 T2 BPC 的期望成本 =（T1 蓝图拷贝 + 发明任务费 + 数据核心 + 解码器）÷ 成功率。
 * 公式全部来自 tools/invention 与 tools/copying 的纯函数（成功率、出图 ME / TE / 流程数、拷贝费），这里只做组合。
 * 需要的 T2 BPC 张数 = 制造任务数（每个任务用一张 BPC，流程数不超过它的流程数），
 * 期望尝试次数 = 张数 ÷ 成功率。
 */
import type { Decryptor } from '../invention';
import type { BaseMaterial } from '../manufacturing';
import type { PlanEnv } from './env';
import type { InventionSource } from './types';

/** 输入的 T1 蓝图拷贝怎么来：自己有 BPO 先拷一份 / 买现成的 / 已经有 */
export type T1Mode = 'copy' | 'buy' | 'free';

export interface InventionOption {
  decryptor?: Decryptor;
  t1: T1Mode;
  /** t1 为 buy 时每份 T1 BPC 的价格；没有就是不知道 */
  t1Price?: number;
  /** T3：用哪种古文物，缺省是成功率最高的 */
  relic?: number;
}

export const DEFAULT_INVENTION_OPTION: InventionOption = { t1: 'copy' };

export interface InventionUse {
  source: InventionSource;
  option: InventionOption;
  probability: number;
  /** 一张 T2 BPC 的流程数 */
  bpcRuns: number;
  me: number;
  te: number;
  /** 需要的 T2 BPC 张数 */
  bpcCount: number;
  /** 期望尝试次数（小数，不取整） */
  attempts: number;
  /** 每次尝试的发明任务费 */
  jobFee: number;
  /** 每次尝试的 T1 拷贝任务费（t1 = copy 时） */
  copyFee: number;
  /** 每次尝试的耗时：发明 + 自己拷贝 */
  attemptSeconds: number;
  inventionSeconds: number;
  copySeconds: number;
  /** 每次尝试的精确秒数（不取整），拆任务计时用 */
  inventionSecondsExact: number;
  copySecondsExact: number;
  /** 每次尝试的数据核心 */
  datacores: BaseMaterial[];
  /** 执行中的计划：手上已经有的发明材料，不用再买 */
  covered?: ReadonlyMap<number, number>;
}

export function planInvention(
  env: PlanEnv,
  given: InventionSource,
  wanted: InventionOption,
  bpcCount: number,
): InventionUse {
  const source = given.relics?.find((entry) => entry.t1BlueprintTypeID === wanted.relic) ?? given;
  // 古文物不用拷贝：手填价格时和买来的拷贝一样算，否则和数据核心一样按市场价买
  const market = source.relic && wanted.t1 !== 'buy';
  const option: InventionOption = market ? { ...wanted, t1: 'free' } : wanted;
  const base = env.invention(source, option.decryptor);
  const copy = option.t1 === 'copy' ? env.copyOne(source) : { fee: 0, seconds: 0 };
  return {
    source,
    option,
    probability: base.probability,
    bpcRuns: base.runs,
    me: base.me,
    te: base.te,
    bpcCount,
    attempts: base.probability > 0 ? bpcCount / base.probability : Number.POSITIVE_INFINITY,
    jobFee: base.jobFee,
    copyFee: copy.fee,
    attemptSeconds: base.inventionSeconds + copy.seconds,
    inventionSeconds: base.inventionSeconds,
    copySeconds: copy.seconds,
    inventionSecondsExact: base.inventionSecondsExact ?? base.inventionSeconds,
    copySecondsExact: copy.secondsExact ?? copy.seconds,
    datacores: market ? [...source.datacores, { typeID: source.t1BlueprintTypeID, quantity: 1 }] : source.datacores,
  };
}

/** 一次尝试里的材料成本（数据核心 + 解码器 + 买的 T1 BPC），价格由调用方给；缺价格返回 undefined */
export function attemptMaterialCost(
  use: InventionUse,
  priceOf: (typeID: number) => number | undefined,
): { cost: number; missing: number[] } {
  const missing: number[] = [];
  let cost = 0;
  for (const core of use.datacores) {
    const price = priceOf(core.typeID);
    if (price === undefined) missing.push(core.typeID);
    else cost += core.quantity * price;
  }
  if (use.option.decryptor) {
    const price = priceOf(use.option.decryptor.typeID);
    if (price === undefined) missing.push(use.option.decryptor.typeID);
    else cost += price;
  }
  if (use.option.t1 === 'buy') {
    if (use.option.t1Price === undefined) missing.push(use.source.t1BlueprintTypeID);
    else cost += Math.max(0, use.option.t1Price);
  }
  return { cost, missing };
}

/** 全部期望尝试的总成本 = 尝试次数 × (任务费 + 拷贝费 + 材料)。期望值不取整 */
export function inventionTotalCost(
  use: InventionUse,
  priceOf: (typeID: number) => number | undefined,
): { cost: number; fee: number; materials: number; missing: number[] } {
  const material = attemptMaterialCost(use, priceOf);
  const fee = use.attempts * (use.jobFee + use.copyFee);
  const materials = use.attempts * material.cost;
  return { cost: fee + materials, fee, materials, missing: material.missing };
}

/** 期望消耗的数据核心 / 解码器数量（向上取整的整数，用在采购清单里） */
export function inventionMaterials(use: InventionUse): BaseMaterial[] {
  if (!Number.isFinite(use.attempts)) return [];
  const result: BaseMaterial[] = use.datacores.map((core) => ({
    typeID: core.typeID,
    quantity: Math.ceil(Math.round(core.quantity * use.attempts * 100) / 100),
  }));
  if (use.option.decryptor) {
    result.push({ typeID: use.option.decryptor.typeID, quantity: Math.ceil(Math.round(use.attempts * 100) / 100) });
  }
  if (!use.covered) return result;
  return result.map((material) => ({ ...material, quantity: Math.max(0, material.quantity - (use.covered!.get(material.typeID) ?? 0)) }));
}

export interface DecryptorRow {
  /** undefined = 不用解码器 */
  decryptor?: Decryptor;
  /** 解码器单价；没有价格为 undefined（此时这一行的成本也是 undefined） */
  price: number | undefined;
  probability: number;
  runs: number;
  me: number;
  te: number;
  /** 每张 T2 BPC 的期望成本 =（发明任务费 + 拷贝费 + 数据核心 + 解码器 + 买的 T1 BPC）÷ 成功率；缺价格为 undefined */
  expectedPerBpc: number | undefined;
  /** 摊到每个流程 */
  expectedPerRun: number | undefined;
  /** 每张 BPC 的期望耗时（秒） */
  expectedSeconds: number;
  best: boolean;
}

/**
 * 解码器对比：「不用」加每种解码器各算一遍，按每流程期望成本标出最低的一行。
 * 各行共用同一个 T1 来源（option.t1），只有解码器不同。
 */
export function compareDecryptorOptions(
  env: PlanEnv,
  source: InventionSource,
  option: InventionOption,
  decryptors: readonly { decryptor: Decryptor; price: number | undefined }[],
  priceOf: (typeID: number) => number | undefined,
): DecryptorRow[] {
  const entries: { decryptor?: Decryptor; price: number | undefined }[] = [
    { decryptor: undefined, price: 0 },
    ...decryptors,
  ];
  const rows: DecryptorRow[] = entries.map((entry) => {
    const use = planInvention(env, source, { ...option, decryptor: entry.decryptor }, 1);
    const own = (typeID: number) => (entry.decryptor && typeID === entry.decryptor.typeID ? entry.price : priceOf(typeID));
    const total = inventionTotalCost(use, own);
    const known = total.missing.length === 0 && Number.isFinite(total.cost);
    return {
      decryptor: entry.decryptor,
      price: entry.price,
      probability: use.probability,
      runs: use.bpcRuns,
      me: use.me,
      te: use.te,
      expectedPerBpc: known ? total.cost : undefined,
      expectedPerRun: known ? total.cost / use.bpcRuns : undefined,
      expectedSeconds: use.attempts * use.attemptSeconds,
      best: false,
    };
  });
  let best = -1;
  rows.forEach((row, index) => {
    if (row.expectedPerRun !== undefined && (best < 0 || row.expectedPerRun < rows[best]!.expectedPerRun!)) best = index;
  });
  if (best >= 0) rows[best]!.best = true;
  return rows;
}
