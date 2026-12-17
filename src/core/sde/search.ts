import type { SdeSearchIndex, SdeSearchRow } from './types';

/** 搜索行在指定语言下的名称；没有该语言时中文界面回退中文名，其它语言回退英文名 */
export const searchRowName = (row: SdeSearchRow, lang: string): string =>
  row[5]?.[lang] || (lang === 'zh' ? row[2] || row[1] : row[1] || row[2]);

/**
 * 物品名称搜索索引（public/sde/types-search.json，构建时生成）。
 *
 * 只做纯内存线性扫描：2.7 万条数据每次查询几毫秒，不需要模糊搜索库。
 */

let searchIndex: Promise<SdeSearchIndex> | null = null;

const loadSearchIndex = (): Promise<SdeSearchIndex> => {
  if (!searchIndex) {
    // 注意用 BASE_URL：GitHub Pages 部署在子路径下
    const url = `${import.meta.env.BASE_URL}sde/types-search.json`;
    searchIndex = fetch(url)
      .then((response) => {
        if (!response.ok) {
          throw new Error('SDE search index missing, run npm run sde:index');
        }
        return response.json() as Promise<SdeSearchIndex>;
      })
      .catch((error) => {
        searchIndex = null;
        throw error;
      });
  }
  return searchIndex;
};

/** 预热搜索索引（打开下拉时调用，避免第一次输入才下载） */
export const preloadSearchIndex = (): Promise<void> => loadSearchIndex().then(() => undefined);

/** 统一的大小写 / 全角空格处理 */
// NFKC 把全角字母数字（中文输入法粘贴常见）折成半角；不换行空格按普通空格处理
const normalize = (value: string) =>
  value.normalize('NFKC').replace(/[\u00a0\u3000]/g, ' ').trim().toLowerCase();

const rowNames = (row: SdeSearchRow): string[] => {
  const names = [row[1], row[2], ...Object.values(row[5] ?? {})];
  return names.map((name) => normalize(name ?? '')).filter((name) => name.length > 0);
};

/** 0 = typeID 完全相等，1 = 名称完全相等，2 = 前缀，3 = 包含，Infinity = 不匹配 */
const rankOf = (row: SdeSearchRow, query: string, numeric: number | undefined): number => {
  if (numeric !== undefined && row[0] === numeric) {
    return 0;
  }
  const names = rowNames(row);
  if (names.some((name) => name === query)) {
    return 1;
  }
  if (names.some((name) => name.startsWith(query))) {
    return 2;
  }
  if (names.some((name) => name.includes(query))) {
    return 3;
  }
  return Number.POSITIVE_INFINITY;
};

/** 匹配到的名称里最短的长度，用于同级别排序 */
const matchedNameLength = (row: SdeSearchRow, query: string): number => {
  const lengths = rowNames(row)
    .filter((name) => name.includes(query))
    .map((name) => name.length);
  return lengths.length > 0 ? Math.min(...lengths) : String(row[0]).length;
};

/** 按名称 / typeID 搜索已发布物品 */
export async function searchTypes(query: string, limit = 50): Promise<SdeSearchRow[]> {
  const normalized = normalize(query);
  if (!normalized) {
    return [];
  }

  const index = await loadSearchIndex();
  const numeric = /^\d+$/.test(normalized) ? Number(normalized) : undefined;

  const matches: { row: SdeSearchRow; rank: number; length: number }[] = [];
  for (const row of index.types) {
    const rank = rankOf(row, normalized, numeric);
    if (rank !== Number.POSITIVE_INFINITY) {
      matches.push({ row, rank, length: matchedNameLength(row, normalized) });
    }
  }

  matches.sort(
    (a, b) => a.rank - b.rank || a.length - b.length || a.row[0] - b.row[0],
  );

  const cappedLimit = Math.max(1, Math.floor(limit));
  return matches.slice(0, cappedLimit).map((match) => match.row);
}

let exactNameMap: Promise<Map<string, number>> | null = null;
let conflictWarned = false;

const buildExactNameMap = (): Promise<Map<string, number>> => {
  if (!exactNameMap) {
    exactNameMap = loadSearchIndex()
      .then((index) => {
        const map = new Map<string, number>();
        for (const row of index.types) {
          for (const raw of [row[1], row[2], ...Object.values(row[5] ?? {})]) {
            const key = normalize(raw ?? '');
            if (!key) {
              continue;
            }
            const existing = map.get(key);
            if (existing === undefined) {
              map.set(key, row[0]);
              continue;
            }
            if (existing !== row[0] && !conflictWarned) {
              conflictWarned = true;
              console.warn('[sde] duplicate type name in search index:', key, existing, row[0]);
            }
            if (row[0] < existing) {
              map.set(key, row[0]);
            }
          }
        }
        return map;
      })
      .catch((error) => {
        exactNameMap = null;
        throw error;
      });
  }
  return exactNameMap;
};

/** 英文或中文名的完全匹配（忽略大小写），返回 typeID */
export async function findTypeByExactName(name: string): Promise<number | undefined> {
  const key = normalize(name);
  if (!key) {
    return undefined;
  }
  const map = await buildExactNameMap();
  return map.get(key);
}

let searchRowMap: Promise<Map<number, SdeSearchRow>> | null = null;

/** typeID → 搜索行（名称、分组、体积、元组别等），用于给已知 typeID 的列表补名称与资料；整个会话只建一次 */
export function getSearchRowMap(): Promise<Map<number, SdeSearchRow>> {
  if (!searchRowMap) {
    searchRowMap = loadSearchIndex()
      .then((index) => new Map(index.types.map((row) => [row[0], row])))
      .catch((error) => {
        searchRowMap = null;
        throw error;
      });
  }
  return searchRowMap;
}
