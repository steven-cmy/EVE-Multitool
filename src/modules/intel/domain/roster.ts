import type { CorpRoster } from './api';

/** EveWho 成员名单的一页（`corplist/{id}/page/{n}`），整理成和后端一样的形状 */
export function eveWhoRoster(body: unknown, page: number, fetchedAt: number): CorpRoster {
  const data = body as {
    characters?: { character_id?: unknown; name?: unknown }[];
    pagination?: { total?: unknown; pages?: unknown };
  } | null;
  const total = Number(data?.pagination?.total);
  const pages = Number(data?.pagination?.pages);
  if (!Array.isArray(data?.characters) || !Number.isFinite(total) || !Number.isFinite(pages)) {
    throw new Error('unreadable EveWho response');
  }
  const members = data.characters.flatMap((row) => {
    const id = Number(row.character_id);
    return Number.isSafeInteger(id) && id > 0 && typeof row.name === 'string'
      ? [{ id, name: row.name }]
      : [];
  });
  return { members, page, pages, total, fetchedAt, source: 'evewho', stale: false };
}

/** 接上下一页；两页取的时间不同时名单可能错位，同一个角色只留一次 */
export function appendMembers(
  list: CorpRoster['members'],
  next: CorpRoster['members'],
): CorpRoster['members'] {
  const seen = new Set(list.map((member) => member.id));
  return [...list, ...next.filter((member) => !seen.has(member.id))];
}
