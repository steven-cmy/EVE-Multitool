import Dexie, { type EntityTable, type Table } from 'dexie';

/**
 * 单条 HTTP 缓存记录。
 *
 * - `query`：主键，GET 用 `url` + 查询参数、POST 用 `url` + JSON body。
 * - `response`：按语言短代码分桶；非多语言接口统一用 `'default'`。
 */
export interface CachedHttpEntry {
  query: string;
  cachedAt: number;
  response: Record<string, { data: unknown; headers: Record<string, unknown> }>;
}

/**
 * 全项目唯一的 Dexie 实例。
 *
 * 每个 `version(n)` 都要声明该版本的完整表结构，旧版本声明必须保留（Dexie 文档要求）。
 * 只使用 CCP 官方数据源；市场统计从 F2 起由 `src/core/capabilities/prices` 的内存缓存负责，
 * 所以 ESIMarket 表在 v4 删除。
 */
/**
 * 需要授权的 ESI 响应缓存（按角色隔离，退出时按 characterId 清掉）。
 * 与公共的 `ESI` 表分开，匿名请求永远读不到角色数据。
 */
export interface CharHttpEntry {
  /** `${characterId}|${url}` */
  query: string;
  characterId: number;
  cachedAt: number;
  /** 响应 `Expires` 头对应的时刻（毫秒），没有则为 0 */
  expiresAt: number;
  etag?: string;
  pages?: number;
  data: unknown;
}

export type CharDataKind = 'skills' | 'blueprints' | 'assets' | 'jobs' | 'planets';

/** 角色数据读取后的落库结果：每个角色每种数据一行 */
export interface CharDataRow {
  characterId: number;
  kind: CharDataKind;
  /** 最近一次成功读取的时刻（毫秒） */
  updatedAt: number;
  data: unknown;
}

/** 工业共用档案（设施 / 角色 / 价格），`data` 的形状见 `tools/industry/plan/types.ts` */
export interface ProfileRow {
  id: string;
  kind: 'facility' | 'character' | 'price';
  data: unknown;
}

/** 生产计划：一份一行，另有一行 `shared` 是共用的选择；`data` 的形状见 `modules/industry/domain/plan/plans.ts` */
export interface PlanRow {
  id: string;
  data: unknown;
}

export const db = new Dexie('EVEMultitool') as Dexie & {
  ESI: EntityTable<CachedHttpEntry, 'query'>;
  ESIChar: EntityTable<CharHttpEntry, 'query'>;
  CharData: Table<CharDataRow, [number, CharDataKind]>;
  Profiles: Table<ProfileRow, string>;
  Plans: Table<PlanRow, string>;
};

db.version(1).stores({
  ESI: 'query',
});

db.version(2)
  .stores({
    ESI: 'query, cachedAt',
    ESIMarket: 'typeId, expires',
    Fuzzwork: 'query, cachedAt',
    EVETycoon: 'query, cachedAt',
  })
  .upgrade(async (tx) => {
    // 缓存数据可以丢弃，升级时清空，避免旧格式记录（旧版本没有 cachedAt / 语言分桶）
    await Promise.all(['ESI', 'ESIMarket', 'Fuzzwork', 'EVETycoon'].map((t) => tx.table(t).clear()));
  });

// v3：只保留 CCP 官方数据源，删除第三方 API（fuzzwork / EVE Tycoon）的缓存表
db.version(3).stores({
  ESI: 'query, cachedAt',
  ESIMarket: 'typeId, expires',
  Fuzzwork: null,
  EVETycoon: null,
});

// v4：市场统计改为内存缓存（src/core/capabilities/prices），删除 ESIMarket 表
db.version(4).stores({
  ESIMarket: null,
});

// v5：角色数据（F0）。ESIChar 是带 Authorization 的响应缓存，CharData 是读取后落库的技能/蓝图/资产/任务
db.version(5).stores({
  ESIChar: 'query, characterId, cachedAt',
  CharData: '[characterId+kind], characterId',
});

// v6：工业共用档案
db.version(6).stores({
  Profiles: 'id, kind',
});

// v7：生产计划
db.version(7).stores({
  Plans: 'id',
});

/** 退出角色时清掉该角色在本机的全部数据 */
export async function clearCharacterData(characterId: number) {
  await Promise.all([
    db.ESIChar.where('characterId').equals(characterId).delete(),
    db.CharData.where('characterId').equals(characterId).delete(),
  ]);
}

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** 清理 7 天前写入的 HTTP 缓存。 */
export async function evictOldCache() {
  const cutoff = Date.now() - MAX_AGE_MS;
  await Promise.all([
    db.ESI.where('cachedAt').below(cutoff).delete(),
    db.ESIChar.where('cachedAt').below(cutoff).delete(),
  ]);
}
