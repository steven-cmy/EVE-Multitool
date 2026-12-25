/**
 * 发明、复制、反应页和生产计划之间带的选择：
 *  - 计划打开这些页时，带上是哪一份计划的哪个组件，和它现在的发明设置；
 *  - 那边选好后带回来：T1 拷贝买还是自己拷、用哪种解码器、哪些反应自己做；
 *  - 不是从计划过去的，带上数量，当作新目标加进计划。
 */
import type { LocationQueryRaw, RouteLocationRaw } from 'vue-router';
import type { DecryptorChoice, InventionPrefs } from './types';

/** 计划里的哪个组件 */
export interface ChoiceRequest {
  typeID: number;
  plan: string;
  invention?: Partial<InventionPrefs>;
}

export interface PlanChoice {
  typeID: number;
  /** 从某份计划来的，回到那一份；没有就按 quantity 加成新目标 */
  plan?: string;
  quantity?: number;
  invention?: Partial<InventionPrefs>;
  /** 改成自己造的物品 */
  build?: number[];
  /** 蓝图改按这个等级算（研究后）；成品是自己拷贝的图纸时，是拷贝的等级 */
  levels?: { me: number; te: number };
  /** 成品是自己拷贝的图纸：每张几个流程 */
  runs?: number;
}

const first = (value: unknown): string | undefined => (Array.isArray(value) ? first(value[0]) : typeof value === 'string' ? value : undefined);
const positive = (value: unknown): number | undefined => {
  const raw = first(value);
  return raw && /^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : undefined;
};

const inventionQuery = (prefs: Partial<InventionPrefs> | undefined): LocationQueryRaw => ({
  ...(prefs?.t1 ? { t1: prefs.t1 } : {}),
  ...(prefs?.t1Price !== undefined && Number.isFinite(prefs.t1Price) ? { t1Price: String(prefs.t1Price) } : {}),
  ...(prefs?.decryptor !== undefined ? { decryptor: String(prefs.decryptor) } : {}),
  ...(prefs?.relic ? { relic: String(prefs.relic) } : {}),
});

function parseInvention(query: Record<string, unknown>): Partial<InventionPrefs> | undefined {
  const t1 = (['buy', 'copy', 'auto'] as const).find((mode) => mode === first(query.t1));
  const rawPrice = first(query.t1Price);
  const price = rawPrice ? Number(rawPrice) : Number.NaN;
  const raw = first(query.decryptor);
  const decryptor: DecryptorChoice | undefined = raw === 'none' || raw === 'auto' ? raw : positive(raw);
  const relic = positive(query.relic);
  const prefs: Partial<InventionPrefs> = {
    ...(t1 ? { t1 } : {}),
    ...(price >= 0 && Number.isFinite(price) ? { t1Price: price } : {}),
    ...(decryptor !== undefined ? { decryptor } : {}),
    ...(relic ? { relic } : {}),
  };
  return Object.keys(prefs).length ? prefs : undefined;
}

/** 加在工业页各活动的地址后面 */
export const choiceRequestQuery = ({ typeID, plan, invention }: ChoiceRequest): LocationQueryRaw => ({ want: String(typeID), plan, ...inventionQuery(invention) });

export function parseChoiceRequest(query: Record<string, unknown>): ChoiceRequest | undefined {
  const typeID = positive(query.want);
  const plan = first(query.plan);
  return typeID && plan ? { typeID, plan, invention: parseInvention(query) } : undefined;
}

const level = (value: unknown, max: number): number | undefined => {
  const raw = first(value);
  return raw && /^\d+$/.test(raw) && Number(raw) <= max ? Number(raw) : undefined;
};

export const choiceLocation = (choice: PlanChoice): RouteLocationRaw => ({
  name: 'industry-plan',
  query: {
    choose: String(choice.typeID),
    ...(choice.plan ? { plan: choice.plan } : {}),
    ...(choice.quantity ? { qty: String(choice.quantity) } : {}),
    ...inventionQuery(choice.invention),
    ...(choice.levels ? { me: String(choice.levels.me), te: String(choice.levels.te) } : {}),
    ...(choice.runs ? { runs: String(choice.runs) } : {}),
    ...(choice.build?.length ? { build: choice.build.join(',') } : {}),
  },
});

export function parseChoice(query: Record<string, unknown>): PlanChoice | undefined {
  const typeID = positive(query.choose);
  const plan = first(query.plan);
  const quantity = positive(query.qty);
  if (!typeID || (!plan && !quantity)) return undefined;
  const build = (first(query.build) ?? '').split(',').flatMap((raw) => positive(raw) ?? []);
  const me = level(query.me, 10);
  const te = level(query.te, 20);
  return {
    typeID,
    plan,
    quantity,
    invention: parseInvention(query),
    build: build.length ? build : undefined,
    levels: me !== undefined && te !== undefined ? { me, te } : undefined,
    ...(positive(query.runs) ? { runs: positive(query.runs) } : {}),
  };
}
