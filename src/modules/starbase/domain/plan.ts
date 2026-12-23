import type { StarbaseData } from './data';
import { ammoFor } from './weapons';

/** 一份母星配置。整份配置都写在网址里，可以直接分享 */

export const SPACES = ['high', 'low', 'null'] as const;
/** 高安（0.5 及以上）、低安（0.1–0.4）、0.0 和虫洞 */
export type Space = (typeof SPACES)[number];

export interface PlanRow {
  typeID: number;
  quantity: number;
  online: boolean;
  /** 炮台用的弹药；不填就用默认弹药 */
  ammo?: number;
}

export interface StarbasePlan {
  tower: number;
  rows: PlanRow[];
  space: Space;
  /** 高安里星系主权势力的宪章；没有势力主权的星系不填 */
  charter?: number;
  /** 燃料块、锶包合物数量；不填就按装满算 */
  fuel?: number;
  strontium?: number;
}

/** 加达里大型控制塔 */
export const DEFAULT_TOWER = 16213;
export const MAX_QUANTITY = 999;
const MAX_FUEL = 100_000_000;

export const defaultPlan = (): StarbasePlan => ({ tower: DEFAULT_TOWER, rows: [], space: 'null' });

const wholeNumber = (text: unknown, max: number): number | undefined => {
  if (typeof text !== 'string' || !/^\d+$/.test(text)) return undefined;
  return Math.min(Number(text), max);
};

/** `17184x2,17185x1o,16694x3a17672`：物品 ID x 数量，a 后面是弹药 ID，结尾的 o 表示离线 */
const parseRows = (text: unknown): PlanRow[] => {
  if (typeof text !== 'string') return [];
  const rows = new Map<number, PlanRow>();
  for (const part of text.split(',')) {
    const match = /^(\d+)x(\d+)(?:a(\d+))?(o?)$/.exec(part);
    if (!match) continue;
    const typeID = Number(match[1]);
    const quantity = Math.min(Number(match[2]), MAX_QUANTITY);
    if (quantity > 0 && !rows.has(typeID)) {
      rows.set(typeID, {
        typeID,
        quantity,
        online: !match[4],
        ...(match[3] ? { ammo: Number(match[3]) } : {}),
      });
    }
  }
  return [...rows.values()];
};

export type PlanQuery = Record<string, string>;

export const parsePlan = (query: Record<string, unknown>): StarbasePlan => {
  const plan = defaultPlan();
  plan.tower = wholeNumber(query.tower, Number.MAX_SAFE_INTEGER) ?? plan.tower;
  plan.rows = parseRows(query.items);
  if (SPACES.includes(query.space as Space)) plan.space = query.space as Space;
  const charter = wholeNumber(query.charter, Number.MAX_SAFE_INTEGER);
  const fuel = wholeNumber(query.fuel, MAX_FUEL);
  const strontium = wholeNumber(query.strontium, MAX_FUEL);
  if (charter !== undefined) plan.charter = charter;
  if (fuel !== undefined) plan.fuel = fuel;
  if (strontium !== undefined) plan.strontium = strontium;
  return plan;
};

export const planQuery = (plan: StarbasePlan): PlanQuery => ({
  tower: String(plan.tower),
  ...(plan.rows.length
    ? {
        items: plan.rows
          .map(
            (row) =>
              `${row.typeID}x${row.quantity}${row.ammo ? `a${row.ammo}` : ''}${row.online ? '' : 'o'}`,
          )
          .join(','),
      }
    : {}),
  space: plan.space,
  ...(plan.charter === undefined ? {} : { charter: String(plan.charter) }),
  ...(plan.fuel === undefined ? {} : { fuel: String(plan.fuel) }),
  ...(plan.strontium === undefined ? {} : { strontium: String(plan.strontium) }),
});

/** 去掉 SDE 里不存在的控制塔、建筑和宪章，以及炮台用不了的弹药（链接写错，或物品已被移除） */
export const cleanPlan = (plan: StarbasePlan, data: StarbaseData): StarbasePlan => {
  const tower =
    data.towerByID.get(plan.tower) ?? data.towerByID.get(DEFAULT_TOWER) ?? data.towers[0];
  const { charter, ...rest } = plan;
  return {
    ...rest,
    tower: tower?.typeID ?? plan.tower,
    rows: plan.rows.flatMap(({ ammo, ...row }) => {
      const structure = data.structureByID.get(row.typeID);
      if (!structure) return [];
      const usable = ammoFor(structure, data).some((item) => item.typeID === ammo);
      return [usable ? { ...row, ammo } : row];
    }),
    ...(tower?.charters.some((row) => row.typeID === charter) ? { charter } : {}),
  };
};

/** 加一座建筑：已经有就数量加一 */
export const addRow = (rows: readonly PlanRow[], typeID: number): PlanRow[] =>
  rows.some((row) => row.typeID === typeID)
    ? rows.map((row) =>
        row.typeID === typeID
          ? { ...row, quantity: Math.min(row.quantity + 1, MAX_QUANTITY) }
          : row,
      )
    : [...rows, { typeID, quantity: 1, online: true }];
