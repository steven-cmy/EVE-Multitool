/**
 * 势力战争的优势值（后端 `/v1/warzone/advantage`）。ESI 没有这份数据，后端定时从 EVE 官网取；
 * 官网取不到时后端给的是上一次的，太旧的不用。
 */
import { backendBase, backendUrl } from '@/core/backend';
import type { components } from '@/core/backend/schema';
import type { FwSystem } from './activity';
import { enemyOf } from './frontlines';

type Advantages = components['schemas']['Advantages'];
/** 势力 → 优势值，0 到 100；没有列出的是 0 */
export type Advantage = ReadonlyMap<number, number>;

/** 超过这么久（秒）的数据不再显示；正常约 10 分钟更新一次 */
const TOO_OLD = 3 * 3600;

export const advantageBySystem = (data: Advantages): Map<number, Advantage> =>
  new Map(
    data.systems.map(({ systemId, factions }) => [
      systemId,
      new Map(factions.map(({ factionId, total }) => [factionId, total])),
    ]),
  );

export async function loadAdvantage(
  fetchImpl: typeof fetch = fetch,
  now = Date.now() / 1000,
): Promise<Map<number, Advantage>> {
  if (!backendBase()) throw new Error('no backend');
  const response = await fetchImpl(backendUrl('/v1/warzone/advantage'));
  if (!response.ok) throw new Error(`backend ${response.status}`);
  const data = (await response.json()) as Advantages;
  if (now - data.fetchedAt > TOO_OLD) throw new Error('advantage data too old');
  return advantageBySystem(data);
}

/** 占领方和对方各有多少 */
export const advantageSides = (row: Advantage, { occupier }: FwSystem) => ({
  occupier: row.get(occupier) ?? 0,
  attacker: row.get(enemyOf(occupier) ?? 0) ?? 0,
});

/** 星系 → 占领方比对方多多少，-100 到 100 */
export function advantageLeads(
  war: ReadonlyMap<number, FwSystem>,
  rows: ReadonlyMap<number, Advantage>,
): Map<number, number> {
  return new Map(
    [...war].flatMap(([id, system]) => {
      const row = rows.get(id);
      if (!row) return [];
      const { occupier, attacker } = advantageSides(row, system);
      return [[id, occupier - attacker] as const];
    }),
  );
}
