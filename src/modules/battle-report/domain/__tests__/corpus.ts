import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import type { BattleUnit } from '../analysis';
import { leftoverIsolated, mergeBattles, type Topology } from '../battle';
import type { BattleEnv } from '../env';
import { clusterEngagements, dropNpcAttackers, isPvpKill } from '../engagement';
import { buildTopology } from '../topology';
import type { BattleKill } from '../types';

/** 语料夹具：12-15 收集的 30 场，来自后端 /v1/kills/window 的原样响应，见 fixtures/battles/index.json */

const DIR = join(__dirname, 'fixtures', 'battles');

const readJson = <T>(file: string): T => JSON.parse(readFileSync(join(DIR, file), 'utf8')) as T;

interface WindowFile {
  id: string;
  windows: { response: { kills: BattleKill[] } }[];
}

interface FactionRow {
  v: number | null;
  vc: number | null;
  a: [number | null, number | null, number | null][];
}

/** 语料的势力字段（scripts/build-battle-factions.mjs 从 zKill 的按天归档取的） */
let factions: Record<string, FactionRow> | undefined;
const withFactions = (kill: BattleKill): BattleKill => {
  factions ??= JSON.parse(
    gunzipSync(readFileSync(join(DIR, 'factions.json.gz'))).toString('utf8'),
  ) as Record<string, FactionRow>;
  const row = factions[String(kill.killmailID)]!;
  return {
    ...kill,
    victim: { ...kill.victim, factionID: row.v ?? undefined },
    attackers: kill.attackers.map((attacker, index) => ({
      ...attacker,
      factionID: row.a[index]?.[2] ?? undefined,
    })),
  };
};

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
  return [...byID.values()].map(withFactions).map(dropNpcAttackers);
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
  const { systems: npcNull } = readJson<{ systems: number[] }>('npc-null-systems.json');
  const graph = new Map<number, number[]>();
  for (const [a, b] of gates.edges) {
    graph.set(a, [...(graph.get(a) ?? []), b]);
    graph.set(b, [...(graph.get(b) ?? []), a]);
  }
  return buildTopology({
    graph,
    positions: new Map(positions.positions.map(([id, x, y, z]) => [id, [x, y, z] as const])),
    security: new Map(Object.entries(security).map(([id, value]) => [Number(id), value])),
    npcNullSystems: new Set(npcNull),
  });
}

/** 语料收集时的敌对关系（产品里从后端取） */
const WARS = [
  [500_003, 500_002],
  [500_001, 500_004],
  [500_011, 500_003],
  [500_011, 500_002],
  [500_010, 500_001],
  [500_010, 500_004],
];
export const corpusHostile = (a: number, b: number): boolean =>
  WARS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/** 注入式环境：不联网取 SDE；除席拉、破碎洞、漂流者洞外的虫洞都可驻地 */
export const corpusEnv: BattleEnv = {
  isResidentialWormhole: (id) => id >= 31_000_000 && id <= 31_999_999 && !NON_RESIDENTIAL.has(id),
  structureTypeIDs: new Set(),
  nonPilotTypeIDs: new Set(readJson<{ ids: number[] }>('non-pilot-types.json').ids),
  hostileFactions: corpusHostile,
};
const NON_RESIDENTIAL = new Set<number>([]);

export interface CorpusResult {
  battles: BattleUnit[];
  isolated: BattleKill[];
}

/** 遭遇聚类 → 战斗合并（孤立击杀参与） */
export function runCorpus(
  id: string,
  topology = corpusTopology(),
  env: BattleEnv = corpusEnv,
): CorpusResult {
  const kills = loadCorpus(id);
  const { engagements, isolated } = clusterEngagements(kills, {
    isResidentialWormhole: env.isResidentialWormhole,
    env,
  });
  const merged = mergeBattles(engagements, topology, { env }, isolated);
  return {
    battles: merged,
    isolated: leftoverIsolated(isolated, merged),
  };
}

/** 击杀数 >= 3 且有玩家攻击者的战斗 */
export const bigBattles = (battles: BattleUnit[]): BattleUnit[] =>
  battles.filter((battle) => battle.kills.length >= 3 && battle.kills.some(isPvpKill));
