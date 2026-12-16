import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import type { BattleUnit } from '../analysis';
import { leftoverIsolated, mergeBattles, type Topology } from '../battle';
import type { BattleEnv } from '../env';
import { clusterEngagements, dropNpcAttackers, isPvpKill } from '../engagement';
import { findSimilarGroups, type SimilarGroup } from '../similar';
import { buildTopology } from '../topology';
import type { BattleKill } from '../types';

/** 语料夹具：12-15 收集的 30 场，来自后端 /v1/kills/window 的原样响应，见 fixtures/battles/index.json */

const DIR = join(__dirname, 'fixtures', 'battles');

const readJson = <T>(file: string): T => JSON.parse(readFileSync(join(DIR, file), 'utf8')) as T;

interface WindowFile {
  id: string;
  windows: { response: { kills: BattleKill[] } }[];
}

/** 读一场语料：按 killmailID 去重各窗口的击杀，NPC 击杀照常保留 */
export function loadCorpus(id: string): BattleKill[] {
  const file = JSON.parse(
    gunzipSync(readFileSync(join(DIR, `${id}.json.gz`))).toString('utf8'),
  ) as WindowFile;
  const byID = new Map<number, BattleKill>();
  for (const window of file.windows) {
    for (const kill of window.response.kills) {
      if (!byID.has(kill.killmailID)) byID.set(kill.killmailID, { ...kill, iskValue: 0 });
    }
  }
  return [...byID.values()].map(dropNpcAttackers);
}

export const CORPUS_IDS = Array.from(
  { length: 30 },
  (_, index) => `c${String(index + 1).padStart(2, '0')}`,
);

/** 真实拓扑：星门图、星系坐标和语料涉及星系的安等 */
export function corpusTopology(): Topology {
  const gates = readJson<{ edges: [number, number][] }>('gates.json');
  const positions = readJson<{ positions: [number, number, number, number][] }>(
    'system-positions.json',
  );
  const { security } = readJson<{ security: Record<string, number> }>('security.json');
  const graph = new Map<number, number[]>();
  for (const [a, b] of gates.edges) {
    graph.set(a, [...(graph.get(a) ?? []), b]);
    graph.set(b, [...(graph.get(b) ?? []), a]);
  }
  return buildTopology({
    graph,
    positions: new Map(positions.positions.map(([id, x, y, z]) => [id, [x, y, z] as const])),
    security: new Map(Object.entries(security).map(([id, value]) => [Number(id), value])),
  });
}

/** 注入式环境：不联网取 SDE；除席拉、破碎洞、漂流者洞外的虫洞都可驻地 */
export const corpusEnv: BattleEnv = {
  isResidentialWormhole: (id) => id >= 31_000_000 && id <= 31_999_999 && !NON_RESIDENTIAL.has(id),
  structureTypeIDs: new Set(),
};
const NON_RESIDENTIAL = new Set<number>([]);

export interface CorpusResult {
  battles: BattleUnit[];
  isolated: BattleKill[];
  similar: SimilarGroup[];
}

/** 遭遇聚类 → 战斗合并（孤立击杀参与）→ 相似分组 */
export function runCorpus(id: string, topology = corpusTopology()): CorpusResult {
  const kills = loadCorpus(id);
  const { engagements, isolated } = clusterEngagements(kills, {
    isResidentialWormhole: corpusEnv.isResidentialWormhole,
  });
  const merged = mergeBattles(engagements, topology, { env: corpusEnv }, isolated);
  return {
    battles: merged,
    isolated: leftoverIsolated(isolated, merged),
    similar: findSimilarGroups(merged),
  };
}

/** 击杀数 >= 3 且有玩家攻击者的战斗 */
export const bigBattles = (battles: BattleUnit[]): BattleUnit[] =>
  battles.filter((battle) => battle.kills.length >= 3 && battle.kills.some(isPvpKill));
