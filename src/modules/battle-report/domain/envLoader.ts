import { getSystemRow } from '@/core/industry';
import { getSolarSystem, listGroupsByCategory, listTypeIdsByGroup } from '@/core/sde/queries';
import {
  battleEnv,
  isResidentialWormhole,
  isWormholeSystemID,
  STRUCTURE_CATEGORY_IDS,
} from './env';

/**
 * 给战斗判定填好环境：每个涉及的虫洞星系是否可驻地（读 SDE 的星系记录，按星系取一次并缓存），
 * 以及建筑、星堡的船型（SDE 分类 65 和 23 下的全部物品，只取一次）。取失败不抛错：
 * 星系退回按星域和名字判断，建筑船型留空（没有建筑击杀的判断）。
 */

let structureTypes: Promise<void> | null = null;
const pending = new Map<number, Promise<void>>();

const loadStructureTypes = (): Promise<void> => {
  if (!structureTypes) {
    structureTypes = (async () => {
      const ids = new Set<number>();
      for (const categoryID of STRUCTURE_CATEGORY_IDS) {
        const groups = await listGroupsByCategory(categoryID);
        const lists = await Promise.all(groups.map((group) => listTypeIdsByGroup(group.groupID, true)));
        for (const list of lists) for (const id of list) ids.add(id);
      }
      battleEnv.setStructureTypes(ids);
    })().catch(() => {
      structureTypes = null;
    });
  }
  return structureTypes;
};

export async function loadBattleEnv(systemIDs: Iterable<number>): Promise<void> {
  const jobs: Promise<void>[] = [loadStructureTypes()];
  for (const id of new Set(systemIDs)) {
    if (!isWormholeSystemID(id) || battleEnv.hasResidential(id)) continue;
    let job = pending.get(id);
    if (!job) {
      job = isResidentialWormhole(
        id,
        (systemID) => getSolarSystem(systemID),
        async (systemID) => {
          const row = await getSystemRow(systemID);
          return row ? { name: row[1] } : undefined;
        },
      )
        .then((value) => battleEnv.setResidential(id, value))
        .finally(() => pending.delete(id));
      pending.set(id, job);
    }
    jobs.push(job);
  }
  await Promise.all(jobs);
}
