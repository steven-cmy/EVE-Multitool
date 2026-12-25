/** 联盟页“现在的成员”：逐个军团读人数，按人数或名称排序。 */

export type MemberSort = 'size' | 'name';

/** esiFetch 被限流时抛出的错误里带的等待秒数；不是限流返回 undefined */
const limitedFor = (error: unknown): number | undefined => {
  const limit = error as {
    __rateLimited?: true;
    __errorLimitExceeded?: true;
    retryAfterSeconds?: number;
  } | null;
  return limit?.__rateLimited || limit?.__errorLimitExceeded
    ? (limit.retryAfterSeconds ?? 60)
    : undefined;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * 逐个读取，每读完一个报告一次。被 ESI 限流时按它给的时间等待后重试同一个，
 * 其他错误记为失败（`undefined`）。`active` 返回 false 后不再发新请求。
 * 并发不超过 `ERROR_LIMIT_RESERVE`，在途请求不会用完错误额度。
 */
export async function loadSizes(
  ids: number[],
  load: (id: number) => Promise<number>,
  onEach: (id: number, size: number | undefined) => void,
  active: () => boolean,
  concurrency = 10,
): Promise<void> {
  let next = 0;
  const read = async (id: number): Promise<number | undefined> => {
    while (active()) {
      try {
        return await load(id);
      } catch (error) {
        const seconds = limitedFor(error);
        if (seconds === undefined) return undefined;
        await sleep(seconds * 1000);
      }
    }
    return undefined;
  };
  const worker = async () => {
    while (next < ids.length && active()) {
      const id = ids[next++]!;
      const size = await read(id);
      if (active()) onEach(id, size);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, ids.length) }, worker));
}

/** 按人数从多到少（没读到的排最后，同人数按名称），或按名称 */
export function sortMembers(
  ids: number[],
  by: MemberSort,
  sizes: Map<number, number | undefined>,
  nameOf: (id: number) => string,
  locale?: string,
): number[] {
  const { compare } = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  const rows = ids.map((id) => ({ id, name: nameOf(id), size: sizes.get(id) ?? -1 }));
  rows.sort(
    (a, b) => (by === 'size' ? b.size - a.size : 0) || compare(a.name, b.name) || a.id - b.id,
  );
  return rows.map((row) => row.id);
}
