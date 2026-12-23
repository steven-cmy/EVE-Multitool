import type { AppraisalTypeInfo } from '@/modules/appraisal/domain/typeInfo';
import type { AppraisalMode } from '@/modules/appraisal/domain/session';
import { isAppraisalPricing, type AppraisalPricing, type WalkFill } from '@/modules/appraisal/domain/pricing';
import { normalizeCoefficient } from '@/modules/appraisal/domain/coefficient';
import type { AppraisalRow, RowKind } from '@/modules/appraisal/domain/row';
import type { BpcBasis } from '@/modules/appraisal/domain/estimate';

/**
 * 估价快照：分享时存到后端的内容，只放“物品、数量和当时的价格”，不放名称和体积。
 * 打开时名称、体积从本地 SDE 重新取，所以按看的人的语言显示，也不会信任快照里的任意文字。
 * 从后端读回来的数据当作不可信输入：`parseSnapshot` 逐字段检查，不合格的丢掉。
 */
export const SNAPSHOT_VERSION = 1;
/** 与后端单份快照 1 MiB 的上限相匹配：一行约 300 字节 */
export const MAX_SNAPSHOT_ROWS = 3000;
export const MAX_UNRECOGNIZED = 100;
const MAX_LINE_LENGTH = 200;

/** 估价时选的市场：交易中心或整个星域 */
export interface SnapshotLocation {
  mode: 'hub' | 'region';
  hubKey?: string;
  regionId: number;
}

type StoredRow = Omit<AppraisalRow, 'name' | 'volume' | 'metaGroupID' | 'published'>;

export interface SnapshotData {
  v: number;
  /** 保存时间（毫秒） */
  savedAt: number;
  mode: AppraisalMode;
  pricing: AppraisalPricing;
  /** 系数（百分比）；行里的价格是没乘过的原价。早期的快照没有这个字段，按 100 处理 */
  coefficient?: number;
  location: SnapshotLocation;
  rows: StoredRow[];
  /** 估价结果的总行数；只在超过上限、没有全部保存时才有 */
  totalRows?: number;
  unrecognized: string[];
}

export interface BuildInput {
  rows: readonly AppraisalRow[];
  mode: AppraisalMode;
  pricing: AppraisalPricing;
  coefficient: number;
  location: SnapshotLocation;
  unrecognized: readonly string[];
  savedAt?: number;
}

const rowToStored = (row: AppraisalRow): StoredRow => {
  // 名称、体积、元组别、是否发布由打开的人从本地 SDE 取
  const stored: Partial<AppraisalRow> = { ...row };
  delete stored.name;
  delete stored.volume;
  delete stored.metaGroupID;
  delete stored.published;
  return stored as StoredRow;
};

export function buildSnapshot(input: BuildInput): SnapshotData {
  return {
    v: SNAPSHOT_VERSION,
    savedAt: input.savedAt ?? Date.now(),
    mode: input.mode,
    pricing: input.pricing,
    coefficient: input.coefficient,
    location: input.location,
    rows: input.rows.slice(0, MAX_SNAPSHOT_ROWS).map(rowToStored),
    ...(input.rows.length > MAX_SNAPSHOT_ROWS ? { totalRows: input.rows.length } : {}),
    unrecognized: input.unrecognized.slice(0, MAX_UNRECOGNIZED).map((line) => line.slice(0, MAX_LINE_LENGTH)),
  };
}

// ---- 读回来：逐字段检查 ----

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const nonNegative = (value: unknown): number | undefined => {
  const n = num(value);
  return n !== undefined && n >= 0 ? n : undefined;
};
const int = (value: unknown, min: number, max: number): number | undefined => {
  const n = num(value);
  return n !== undefined && Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | undefined =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;

const KINDS = ['market', 'bpc', 'abyssal', 'removed'] as const;
const BPC_BASES = ['copy', 'invention', 'reverse', 'special', 'removed', 'none'] as const;
const CONTRACT_BASES = ['exact', 'any_me', 'type'] as const;

const parseFill = (value: unknown): WalkFill | undefined => {
  if (!isObject(value)) return undefined;
  const filled = nonNegative(value.filled);
  const total = nonNegative(value.total);
  const average = nonNegative(value.average);
  if (filled === undefined || total === undefined || average === undefined) return undefined;
  return { filled, total, average, short: value.short === true };
};

const parseRegional = (value: unknown): AppraisalRow['regionalAverage'] => {
  if (value === null) return null;
  if (!isObject(value)) return undefined;
  const average = nonNegative(value.average);
  const volume = nonNegative(value.volume);
  const date = typeof value.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.date) ? value.date : undefined;
  return average !== undefined && volume !== undefined && date ? { average, volume, date } : undefined;
};

const parseContract = (value: unknown): AppraisalRow['contract'] => {
  if (!isObject(value)) return undefined;
  const n = nonNegative(value.n);
  const basis = oneOf(value.basis, CONTRACT_BASES);
  const snapshotAt = nonNegative(value.snapshotAt);
  return n !== undefined && basis && snapshotAt !== undefined ? { n, basis, snapshotAt } : undefined;
};

type ParsedRow = StoredRow;

function parseRow(value: unknown): ParsedRow | undefined {
  if (!isObject(value)) return undefined;
  const typeID = int(value.typeID, 1, 2_000_000_000);
  const quantity = int(value.quantity, 1, Number.MAX_SAFE_INTEGER);
  const kind: RowKind | undefined = oneOf(value.kind, KINDS);
  if (typeID === undefined || quantity === undefined || !kind) return undefined;
  const key = typeof value.key === 'string' && value.key.length > 0 && value.key.length <= 64 ? value.key : String(typeID);
  const form = oneOf(value.form, ['bpc', 'bpo'] as const);
  return {
    key,
    kind,
    typeID,
    quantity,
    bpcRuns: int(value.bpcRuns, 1, 1_000_000),
    bpcMe: int(value.bpcMe, 0, 100),
    bpcBasis: oneOf(value.bpcBasis, BPC_BASES) as BpcBasis | undefined,
    estimateLow: nonNegative(value.estimateLow),
    estimateHigh: nonNegative(value.estimateHigh),
    lossMaking: value.lossMaking === true ? true : undefined,
    blueprint: value.blueprint === true ? true : undefined,
    form,
    formKnown: value.formKnown === true ? true : undefined,
    canToggle: value.canToggle === true ? true : undefined,
    buy: nonNegative(value.buy) ?? 0,
    sell: nonNegative(value.sell) ?? 0,
    reference: nonNegative(value.reference),
    buyFill: parseFill(value.buyFill),
    sellFill: parseFill(value.sellFill),
    regionalAverage: parseRegional(value.regionalAverage),
    priced: value.priced === true ? true : undefined,
    contract: parseContract(value.contract),
  };
}

function parseLocation(value: unknown): SnapshotLocation | undefined {
  if (!isObject(value)) return undefined;
  const regionId = int(value.regionId, 1, 2_000_000_000);
  if (regionId === undefined) return undefined;
  const hubKey = typeof value.hubKey === 'string' && value.hubKey.length <= 32 ? value.hubKey : undefined;
  return { mode: value.mode === 'region' ? 'region' : 'hub', hubKey, regionId };
}

export interface ParsedSnapshot {
  savedAt: number;
  mode: AppraisalMode;
  pricing: AppraisalPricing;
  coefficient: number;
  location: SnapshotLocation;
  rows: ParsedRow[];
  /** 分享时没有全部保存：原来的总行数 */
  totalRows?: number;
  unrecognized: string[];
}

/** 检查后端读回来的内容；版本不认识、没有可用的行时返回 undefined */
export function parseSnapshot(raw: unknown): ParsedSnapshot | undefined {
  if (!isObject(raw) || raw.v !== SNAPSHOT_VERSION || !Array.isArray(raw.rows)) return undefined;
  const location = parseLocation(raw.location);
  const savedAt = nonNegative(raw.savedAt);
  if (!location || savedAt === undefined) return undefined;
  const rows = raw.rows
    .slice(0, MAX_SNAPSHOT_ROWS)
    .map(parseRow)
    .filter((row): row is ParsedRow => row !== undefined);
  if (rows.length === 0) return undefined;
  const unrecognized = Array.isArray(raw.unrecognized)
    ? raw.unrecognized
        .filter((line): line is string => typeof line === 'string')
        .slice(0, MAX_UNRECOGNIZED)
        .map((line) => line.slice(0, MAX_LINE_LENGTH))
    : [];
  return {
    savedAt,
    mode: raw.mode === 'quick' ? 'quick' : 'exact',
    pricing: isAppraisalPricing(raw.pricing) ? raw.pricing : 'walk',
    coefficient: normalizeCoefficient(raw.coefficient),
    location,
    rows,
    totalRows: int(raw.totalRows, rows.length + 1, Number.MAX_SAFE_INTEGER),
    unrecognized,
  };
}

/** 补上名称、体积等本地资料；本地 SDE 里找不到的物品丢掉。未发布的物品一律按“已移除”显示 */
export function hydrateRows(
  rows: readonly ParsedRow[],
  infos: ReadonlyMap<number, AppraisalTypeInfo>,
): AppraisalRow[] {
  return rows.flatMap((row) => {
    const info = infos.get(row.typeID);
    if (!info) return [];
    return [
      {
        ...row,
        kind: info.published ? row.kind : ('removed' as const),
        name: info.name,
        volume: info.volume,
        metaGroupID: info.metaGroupID,
        published: info.published,
      },
    ];
  });
}

/** 去掉价格相关的字段：切到实时价格时重新取价，之前的快照价格不能留着 */
export function clearPrices(row: AppraisalRow): AppraisalRow {
  return {
    ...row,
    buy: 0,
    sell: 0,
    reference: undefined,
    buyFill: undefined,
    sellFill: undefined,
    regionalAverage: undefined,
    priced: undefined,
    estimateLow: undefined,
    estimateHigh: undefined,
    bpcBasis: undefined,
    lossMaking: undefined,
    contract: undefined,
  };
}
