import type { BattleKillmail } from '@/core/capabilities/kills/types';
import { getGroup, getSearchRowMap } from '@/core/sde';
import { slotOfFlag } from '@/shared/fit/fit';

/**
 * 把一种船的损失按配置归类：高/中/低槽、改装件、子系统里装备所在的组（弹药和无人机不看）
 * 完全一样的算同一套配置。
 */

const CHARGE_CATEGORY = 8;

/** 装备的组；弹药和认不出的类型返回 `undefined` */
export type ModuleGroupOf = (typeID: number) => number | undefined;

export interface FitCluster {
  count: number;
  /** 这套配置里最近一次的损失，弹窗里展示它实际的装配 */
  kill: BattleKillmail;
}

export interface FitClusters {
  clusters: FitCluster[];
  /** 没有装配数据、没参与归类的损失数 */
  missing: number;
}

const signature = (kill: BattleKillmail, groupOf: ModuleGroupOf): string =>
  kill
    .fit!.flatMap((item) => {
      const slot = slotOfFlag(item.flag);
      if (!slot || slot === 'drone' || slot === 'fighter') return [];
      const group = groupOf(item.typeID);
      return group === undefined ? [] : Array<string>(item.quantity).fill(`${slot}:${group}`);
    })
    .sort()
    .join(' ');

/** 按次数、再按最近时间排序 */
export function clusterFits(losses: BattleKillmail[], groupOf: ModuleGroupOf): FitClusters {
  const found = new Map<string, FitCluster>();
  let missing = 0;
  for (const kill of losses) {
    if (!kill.fit) {
      missing += 1;
      continue;
    }
    const key = signature(kill, groupOf);
    const cluster = found.get(key);
    if (!cluster) {
      found.set(key, { count: 1, kill });
      continue;
    }
    cluster.count += 1;
    if (Date.parse(kill.time) > Date.parse(cluster.kill.time)) cluster.kill = kill;
  }
  const clusters = [...found.values()].sort(
    (a, b) => b.count - a.count || Date.parse(b.kill.time) - Date.parse(a.kill.time),
  );
  return { clusters, missing };
}

export async function loadModuleGroups(losses: BattleKillmail[]): Promise<ModuleGroupOf> {
  const rows = await getSearchRowMap();
  const types = new Set(losses.flatMap((kill) => kill.fit?.map((item) => item.typeID) ?? []));
  const groups = new Set([...types].flatMap((id) => rows.get(id)?.[3] ?? []));
  const charges = new Set<number>();
  await Promise.all(
    [...groups].map(async (id) => {
      if ((await getGroup(id))?.categoryID === CHARGE_CATEGORY) charges.add(id);
    }),
  );
  return (typeID) => {
    const group = rows.get(typeID)?.[3];
    return group === undefined || charges.has(group) ? undefined : group;
  };
}
