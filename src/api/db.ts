import Dexie, { type EntityTable } from 'dexie';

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
 * 只使用 CCP 官方数据源；市场统计从 F2 起由 `src/api/market` 的内存缓存负责，
 * 所以 ESIMarket 表在 v4 删除。
 */
export const db = new Dexie('EVEMultitool') as Dexie & {
  ESI: EntityTable<CachedHttpEntry, 'query'>;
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

// v4：市场统计改为内存缓存（src/api/market），删除 ESIMarket 表
db.version(4).stores({
  ESIMarket: null,
});

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** 清理 7 天前写入的 HTTP 缓存。 */
export async function evictOldCache() {
  const cutoff = Date.now() - MAX_AGE_MS;
  await db.ESI.where('cachedAt').below(cutoff).delete();
}
