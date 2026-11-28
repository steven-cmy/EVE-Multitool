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

export interface ESIMarketStatsRow {
  weightedAverage: number;
  max: number;
  min: number;
  stddev: number;
  median: number;
  volume: number;
  orderCount: number;
  percentile: number;
}

export interface ESIMarketStatRow {
  typeId: number;
  buy: ESIMarketStatsRow;
  sell: ESIMarketStatsRow;
  expires: number;
  pages?: number;
}

/**
 * 全项目唯一的 Dexie 实例。
 *
 * 每个 `version(n)` 都要声明该版本的完整表结构，旧版本声明必须保留（Dexie 文档要求）。
 * 只使用 CCP 官方数据源，所以缓存表只有 ESI 与 ESIMarket（后者 F2 会删除）。
 */
export const db = new Dexie('EVEMultitool') as Dexie & {
  ESI: EntityTable<CachedHttpEntry, 'query'>;
  ESIMarket: EntityTable<ESIMarketStatRow, 'typeId'>;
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

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** 清理 7 天前写入的 HTTP 缓存，以及已过期的市场统计。 */
export async function evictOldCache() {
  const cutoff = Date.now() - MAX_AGE_MS;
  await Promise.all([
    db.ESI.where('cachedAt').below(cutoff).delete(),
    db.ESIMarket.where('expires').below(Date.now()).delete(),
  ]);
}
