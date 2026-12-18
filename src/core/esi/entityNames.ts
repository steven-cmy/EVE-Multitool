import { fetchEntityNames, NAMES_BATCH } from './names';

/**
 * 联盟 / 军团 / 角色名称：优先用后端在击杀入库时存下的名称，没有的再批量走匿名的 `POST /universe/names`，只在内存里缓存。
 * 解析失败的 id 不会有条目，调用方回退显示 ID。
 */
const names = new Map<number, string>();
const failed = new Set<number>();

export const getCachedEntityName = (id: number): string | undefined => names.get(id);

export async function resolveEntityNames(
  ids: Iterable<number>,
  onBatch?: (done: number, total: number) => void,
): Promise<Map<number, string>> {
  const wanted = [...new Set(ids)].filter((id) => Number.isInteger(id) && id > 0);
  const missing = wanted.filter((id) => !names.has(id) && !failed.has(id));
  const batches = Math.ceil(missing.length / NAMES_BATCH);
  for (let start = 0; start < missing.length; start += NAMES_BATCH) {
    onBatch?.(start / NAMES_BATCH + 1, batches);
    const chunk = missing.slice(start, start + NAMES_BATCH);
    try {
      for (const row of await fetchEntityNames(chunk)) {
        names.set(row.id, row.name);
      }
      for (const id of chunk) {
        if (!names.has(id)) failed.add(id);
      }
    } catch (error) {
      // 限流或网络问题：这次不记为失败，下次还会再试
      console.warn('Entity name lookup failed:', (error as Error)?.message);
    }
  }
  return new Map(wanted.flatMap((id) => (names.has(id) ? [[id, names.get(id)!] as const] : [])));
}
