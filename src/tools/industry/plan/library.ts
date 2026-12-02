/**
 * 蓝图库与库存（纯函数，不依赖 Vue / Pinia / axios）：
 *  - 蓝图库 = ESI 角色蓝图（可多个角色合并）+ 手填 / 粘贴 / JSON 导入的蓝图；同一张蓝图手填优先于 ESI；
 *  - 库存 = ESI 资产（可按位置过滤，过滤在调用方）+ 粘贴的库存，合并成 typeID → 数量；
 *  - 解析粘贴文本 / JSON，坏行不抛错，返回跳过的行供界面提示。
 */

/** ESI 蓝图行里这里用得到的字段（EsiBlueprintRow 结构兼容） */
export interface RawBlueprint {
  type_id: number;
  /** -1 / -2 = 原版（BPO）；其余为拷贝（BPC） */
  quantity: number;
  /** BPC 剩余流程数 */
  runs: number;
  material_efficiency: number;
  time_efficiency: number;
}

export type LibrarySource = 'esi' | 'manual';

/** 手填 / 导入的蓝图（存进计划，不含来源） */
export interface ManualBlueprint {
  blueprintTypeID: number;
  me: number;
  te: number;
  original: boolean;
  /** BPC 剩余流程数；BPO 不用 */
  runs: number;
}

/** 蓝图库里某张蓝图（同一 typeID 合并后的结果） */
export interface LibraryEntry {
  blueprintTypeID: number;
  me: number;
  te: number;
  original: boolean;
  /** 选中的那张拷贝的剩余流程数；BPO 为 Infinity */
  runs: number;
  /** 拥有的、ME / TE 相同的拷贝流程数合计（手填则等于 runs）；BPO 为 Infinity */
  ownedRuns: number;
  source: LibrarySource;
}

export type Library = ReadonlyMap<number, LibraryEntry>;

const clampInt = (value: unknown, min: number, max: number, fallback = 0): number => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};
export const clampMe = (value: unknown) => clampInt(value, 0, 10);
export const clampTe = (value: unknown) => clampInt(value, 0, 20);
const clampRuns = (value: unknown) => clampInt(value, 1, 1_000_000, 1);

export const isOriginal = (row: Pick<RawBlueprint, 'quantity'>) => row.quantity === -1 || row.quantity === -2;

/** 同一张蓝图多份时谁更好：原版 > 拷贝；ME 高 > TE 高 > 流程多 */
const betterBlueprint = (a: LibraryEntry, b: LibraryEntry): boolean => {
  if (a.original !== b.original) return a.original;
  if (a.me !== b.me) return a.me > b.me;
  if (a.te !== b.te) return a.te > b.te;
  return a.runs > b.runs;
};

/** 把 ESI 蓝图行（可来自多个角色）合并成 blueprintTypeID → 最好的一张 */
export function libraryFromEsi(groups: readonly (readonly RawBlueprint[])[]): Map<number, LibraryEntry> {
  const best = new Map<number, LibraryEntry>();
  const copies = new Map<number, LibraryEntry[]>();
  for (const rows of groups) {
    for (const row of rows) {
      if (!Number.isInteger(row.type_id) || row.type_id <= 0) continue;
      const original = isOriginal(row);
      const entry: LibraryEntry = {
        blueprintTypeID: row.type_id,
        me: clampMe(row.material_efficiency),
        te: clampTe(row.time_efficiency),
        original,
        runs: original ? Number.POSITIVE_INFINITY : Math.max(0, Math.round(row.runs) || 0),
        ownedRuns: original ? Number.POSITIVE_INFINITY : Math.max(0, Math.round(row.runs) || 0),
        source: 'esi',
      };
      const current = best.get(entry.blueprintTypeID);
      if (!current || betterBlueprint(entry, current)) best.set(entry.blueprintTypeID, entry);
      if (!original) {
        const list = copies.get(entry.blueprintTypeID);
        if (list) list.push(entry);
        else copies.set(entry.blueprintTypeID, [entry]);
      }
    }
  }
  // 拷贝：把 ME / TE 与选中那张相同的拷贝流程数加起来（多张拷贝可以分别开任务）
  for (const [typeID, entry] of best) {
    if (entry.original) continue;
    entry.ownedRuns = (copies.get(typeID) ?? [])
      .filter((copy) => copy.me === entry.me && copy.te === entry.te)
      .reduce((sum, copy) => sum + copy.runs, 0);
  }
  return best;
}

/** 手填的蓝图覆盖 ESI 的（手填是用户明确指定的值，如已研究到的目标 ME / TE） */
export function mergeLibrary(
  esi: ReadonlyMap<number, LibraryEntry>,
  manual: readonly ManualBlueprint[],
): Map<number, LibraryEntry> {
  const merged = new Map(esi);
  for (const row of manual) {
    merged.set(row.blueprintTypeID, {
      blueprintTypeID: row.blueprintTypeID,
      me: clampMe(row.me),
      te: clampTe(row.te),
      original: row.original,
      runs: row.original ? Number.POSITIVE_INFINITY : clampRuns(row.runs),
      ownedRuns: row.original ? Number.POSITIVE_INFINITY : clampRuns(row.runs),
      source: 'manual',
    });
  }
  return merged;
}

/** 校验存档里的手填蓝图列表（同一张蓝图只留最后一条） */
export function parseManualBlueprints(raw: unknown): ManualBlueprint[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<number, ManualBlueprint>();
  for (const item of raw) {
    const v = item as Record<string, unknown> | null;
    const id = v && typeof v === 'object' ? Number(v.blueprintTypeID ?? v.typeID) : NaN;
    if (!Number.isInteger(id) || id <= 0) continue;
    const original = v!.original === true;
    byId.set(id, {
      blueprintTypeID: id,
      me: clampMe(v!.me),
      te: clampTe(v!.te),
      original,
      runs: original ? 1 : clampRuns(v!.runs),
    });
  }
  return [...byId.values()];
}

// ---------------------------------------------------------------------------
// 导入 / 导出
// ---------------------------------------------------------------------------

export const serializeLibrary = (manual: readonly ManualBlueprint[]): string =>
  JSON.stringify(
    {
      version: 1,
      blueprints: manual.map((b) => ({ typeID: b.blueprintTypeID, me: b.me, te: b.te, original: b.original, runs: b.runs })),
    },
    null,
    2,
  );

/** JSON 导入：整体不是合法 JSON 时抛错；单行不合法的跳过并计数 */
export function parseLibraryJson(text: string): { blueprints: ManualBlueprint[]; skipped: number } {
  const data = JSON.parse(text) as unknown;
  const list = Array.isArray(data) ? data : (data as { blueprints?: unknown } | null)?.blueprints;
  if (!Array.isArray(list)) throw new Error('not a blueprint list');
  const blueprints = parseManualBlueprints(list);
  return { blueprints, skipped: list.length - blueprints.length };
}

export interface PasteBlueprintRow {
  /** 名称或 typeID（待解析成蓝图 typeID） */
  ref: string | number;
  me: number;
  te: number;
  original: boolean;
  runs: number;
}

const splitFields = (line: string): string[] => {
  const fields = line.includes('\t') ? line.split('\t') : /[,;]/.test(line) ? line.split(/[,;]/) : line.split(/\s{2,}/);
  return fields.map((field) => field.trim()).filter((field) => field.length > 0);
};
const ORIGINAL_WORDS = /^(bpo|original|原版|∞|オリジナル|오리지널|оригинал|-1|-2)$/i;
const parseNumberField = (value: string | undefined): number | undefined => {
  if (value === undefined) return undefined;
  const n = Number(value.replace(/[\s,_]/g, ''));
  return Number.isFinite(n) ? n : undefined;
};

/**
 * 粘贴格式：每行 `名称或 typeID, ME, TE, 流程数 或 BPO`（制表符 / 逗号 / 分号 / 两个以上空格分隔）。
 * 缺省 ME / TE = 0，缺省流程 = 原版。
 */
export function parseBlueprintPaste(text: string): { rows: PasteBlueprintRow[]; skipped: string[] } {
  const rows: PasteBlueprintRow[] = [];
  const skipped: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [head, meText, teText, runText] = splitFields(line);
    if (!head) {
      skipped.push(line);
      continue;
    }
    const me = meText === undefined ? 0 : parseNumberField(meText);
    const te = teText === undefined ? 0 : parseNumberField(teText);
    if (me === undefined || te === undefined) {
      skipped.push(line);
      continue;
    }
    const original = runText === undefined || ORIGINAL_WORDS.test(runText);
    const runs = original ? 1 : parseNumberField(runText);
    if (runs === undefined || runs < 1) {
      skipped.push(line);
      continue;
    }
    rows.push({ ref: /^\d+$/.test(head) ? Number(head) : head, me: clampMe(me), te: clampTe(te), original, runs: clampRuns(runs) });
  }
  return { rows, skipped };
}

/** 把解析后的粘贴行落成手填蓝图；resolve 把名称 / typeID 解析成蓝图 typeID（不是蓝图返回 undefined） */
export function finishBlueprintPaste(
  rows: readonly PasteBlueprintRow[],
  resolve: (ref: string | number) => number | undefined,
): { blueprints: ManualBlueprint[]; unknown: string[] } {
  const blueprints: ManualBlueprint[] = [];
  const unknown: string[] = [];
  for (const row of rows) {
    const blueprintTypeID = resolve(row.ref);
    if (blueprintTypeID === undefined) unknown.push(String(row.ref));
    else blueprints.push({ blueprintTypeID, me: row.me, te: row.te, original: row.original, runs: row.runs });
  }
  return { blueprints, unknown };
}

// ---------------------------------------------------------------------------
// 库存
// ---------------------------------------------------------------------------

export type Stock = Record<number, number>;

export interface PasteStockRow {
  ref: string | number;
  quantity: number;
}

/** 粘贴库存：每行 `名称或 typeID <制表符/逗号/两个以上空格> 数量`；游戏里 Ctrl+C 的库存列表也能直接粘贴 */
export function parseStockPaste(text: string): { rows: PasteStockRow[]; skipped: string[] } {
  const rows: PasteStockRow[] = [];
  const skipped: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const fields = splitFields(line);
    let head = fields[0];
    let quantity = fields.length > 1 ? parseNumberField(fields[1]) : undefined;
    if (fields.length === 1) {
      // 「名称 数量」「名称 x 数量」：最后一个词是数量
      const match = /^(.*?\S)(?:\s+[x×])?\s+(\d[\d,._]*)$/i.exec(line);
      if (match) {
        head = match[1];
        quantity = parseNumberField(match[2]);
      }
    }
    if (!head || quantity === undefined || !(quantity > 0)) {
      skipped.push(line);
      continue;
    }
    rows.push({ ref: /^\d+$/.test(head) ? Number(head) : head, quantity: Math.floor(quantity) });
  }
  return { rows, skipped };
}

export function finishStockPaste(
  rows: readonly PasteStockRow[],
  resolve: (ref: string | number) => number | undefined,
): { stock: Stock; unknown: string[] } {
  const stock: Stock = {};
  const unknown: string[] = [];
  for (const row of rows) {
    const typeID = resolve(row.ref);
    if (typeID === undefined) unknown.push(String(row.ref));
    else stock[typeID] = (stock[typeID] ?? 0) + row.quantity;
  }
  return { stock, unknown };
}

/** 校验存档里的库存表 */
export function parseStock(raw: unknown): Stock {
  const stock: Stock = {};
  if (raw && typeof raw === 'object') {
    for (const [key, value] of Object.entries(raw)) {
      const typeID = Number(key);
      if (Number.isInteger(typeID) && typeID > 0 && typeof value === 'number' && Number.isFinite(value) && value > 0) {
        stock[typeID] = Math.floor(value);
      }
    }
  }
  return stock;
}

/** 多个来源（ESI 资产、粘贴）相加 */
export function mergeStock(...sources: readonly Stock[]): Stock {
  const stock: Stock = {};
  for (const source of sources) {
    for (const [key, quantity] of Object.entries(source)) {
      stock[Number(key)] = (stock[Number(key)] ?? 0) + quantity;
    }
  }
  return stock;
}

/** ESI 资产行 → 库存（同 typeID 数量相加；只算物品，不管容器） */
export function stockFromAssets(rows: readonly { type_id: number; quantity: number }[]): Stock {
  const stock: Stock = {};
  for (const row of rows) {
    if (row.quantity > 0) stock[row.type_id] = (stock[row.type_id] ?? 0) + row.quantity;
  }
  return stock;
}

/** 一个物品从库存里能抵多少（库存不改动，只算这一次） */
export const stockCovers = (stock: Readonly<Stock> | undefined, typeID: number, demand: number): number =>
  Math.min(demand, Math.max(0, stock?.[typeID] ?? 0));
