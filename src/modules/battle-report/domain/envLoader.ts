import { backendBase, backendUrl } from '@/core/backend';
import { getSystemRow } from '@/core/industry';
import { getSolarSystem, listGroupsByCategory, listTypeIdsByGroup } from '@/core/sde/queries';
import {
  battleEnv,
  type FactionWarfareData,
  isResidentialWormhole,
  isWormholeSystemID,
  NON_PILOT_CATEGORY_IDS,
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
      const structures = new Set<number>();
      const nonPilot = new Set<number>();
      for (const categoryID of NON_PILOT_CATEGORY_IDS) {
        const groups = await listGroupsByCategory(categoryID);
        const lists = await Promise.all(
          groups.map((group) => listTypeIdsByGroup(group.groupID, true)),
        );
        const isStructure = (STRUCTURE_CATEGORY_IDS as readonly number[]).includes(categoryID);
        for (const list of lists) {
          for (const id of list) {
            nonPilot.add(id);
            if (isStructure) structures.add(id);
          }
        }
      }
      battleEnv.setStructureTypes(structures);
      battleEnv.setNonPilotTypes(nonPilot);
    })().catch(() => {
      structureTypes = null;
    });
  }
  return structureTypes;
};

const FW_TIMEOUT_MS = 5000;
/** 敌对关系会变，拿到之后隔这么久再取 */
const FW_TTL_MS = 6 * 3_600_000;
let factionWarfareAt: number | undefined;

/**
 * 势力战争的敌对关系和民兵军团，归类击杀之前取好。取不到（没配后端、离线、旧版本后端）
 * 就保持现状：不启用势力规则。
 */
export async function loadFactionWarfare(
  fetchImpl: typeof fetch = fetch,
  now: number = Date.now(),
): Promise<void> {
  if (!backendBase()) return;
  if (factionWarfareAt !== undefined && now - factionWarfareAt < FW_TTL_MS) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FW_TIMEOUT_MS);
  try {
    const response = await fetchImpl(backendUrl('/v1/kills/fw'), { signal: controller.signal });
    if (!response.ok) return;
    const data = (await response.json()) as FactionWarfareData;
    if (!Array.isArray(data?.wars) || !data.militia) return;
    battleEnv.setFactionWarfare(data);
    factionWarfareAt = now;
  } catch {
    // 下次查询再试
  } finally {
    clearTimeout(timer);
  }
}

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
