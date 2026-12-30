import type { Localized, SdeLang } from '@/core/sde/types';

/** public/sde/agents.json，由 scripts/agents.mjs 生成；每一列的意思写在那里 */
export interface AgentsFile {
  release: string;
  agents: [number, number, number, number, number, number, 0 | 1][];
  corporations: [id: number, factionID: number][];
  divisions: [id: number, name: Localized][];
  sites: [id: number, systemID: number, x?: number, y?: number, z?: number][];
  research: number[][];
  fields: [skillID: number, datacoreID: number, name: Localized][];
  names: [id: number, name: Localized][];
}
/** public/sde/agent-names-<语言>.json，顺序和 agents 一样 */
export interface AgentNamesFile {
  release: string;
  names: string[];
}
/** data/sites.json：信标名称，由 scripts/build-agent-sites.mjs 从客户端取 */
export interface SitesFile {
  client: number;
  sites: Record<string, { name: Localized; scan?: boolean }>;
}

export const AGENT_KINDS = [
  'basic',
  'research',
  'career',
  'warfare',
  'epic',
  'paragon',
  'storyline',
  'concord',
  'event',
  'tutorial',
] as const;
export type AgentKind = (typeof AGENT_KINDS)[number];
/** SDE 的 agentTypes → 页面上的种类 */
const KIND_OF: Record<number, AgentKind> = {
  2: 'basic',
  3: 'tutorial',
  4: 'research',
  5: 'concord',
  6: 'storyline',
  7: 'storyline',
  8: 'event',
  9: 'warfare',
  10: 'epic',
  11: 'tutorial',
  12: 'career',
  13: 'paragon',
};
/** 多半是老内容，默认不列 */
const HIDDEN: ReadonlySet<AgentKind> = new Set(['event', 'tutorial']);

/** 有自己图标的；一个代理人可以有两个，例如既是科研又能定位 */
export const AGENT_MARKS = ['locator', 'research', 'career', 'warfare', 'epic', 'paragon'] as const;
export type AgentMark = (typeof AGENT_MARKS)[number];

export interface AgentSite {
  id: number;
  systemID: number;
  /** 空对象 = 客户端数据里还没有它，写“未知信标” */
  name: Localized;
  /** 要用探针扫描，不在总览里 */
  scan: boolean;
}
export interface ResearchField {
  skillID: number;
  /** 0 = 没有对应的数据核心 */
  datacoreID: number;
  name: Localized;
}
export interface Agent {
  id: number;
  name: string;
  corporationID: number;
  factionID: number;
  systemID: number;
  /** 空间站和信标只有一个 */
  stationID?: number;
  site?: AgentSite;
  level: number;
  divisionID: number;
  kind: AgentKind;
  locator: boolean;
  marks: AgentMark[];
  fields: ResearchField[];
}
export interface AgentData {
  agents: Agent[];
  byID: ReadonlyMap<number, Agent>;
  byStation: ReadonlyMap<number, Agent[]>;
  /** 星系 → 太空里的代理人 */
  inSpace: ReadonlyMap<number, Agent[]>;
  divisions: ReadonlyMap<number, Localized>;
}

/** 活动和教程类：默认不列，另外写有几个 */
export const isHidden = (agent: Agent): boolean => HIDDEN.has(agent.kind);

/** 一群代理人里出现过的图标，顺序固定 */
export const marksOf = (agents: readonly Agent[]): AgentMark[] =>
  AGENT_MARKS.filter((mark) => agents.some(({ marks }) => marks.includes(mark)));

/** 名单里的顺序：定位在前，然后是科研，再按等级从高到低 */
const byRank = (a: Agent, b: Agent): number =>
  Number(b.locator) - Number(a.locator) ||
  Number(b.kind === 'research') - Number(a.kind === 'research') ||
  b.level - a.level ||
  a.id - b.id;

const groupSorted = (agents: readonly Agent[], keyOf: (agent: Agent) => number | undefined) => {
  const out = new Map<number, Agent[]>();
  for (const agent of agents) {
    const key = keyOf(agent);
    if (key === undefined) continue;
    const group = out.get(key);
    if (group) group.push(agent);
    else out.set(key, [agent]);
  }
  for (const group of out.values()) group.sort(byRank);
  return out;
};

/** @param systemOf 空间站在哪个星系；查不到的空间站，里面的代理人不列 */
export function buildAgentData(
  file: AgentsFile,
  { names }: AgentNamesFile,
  { sites: siteNames }: SitesFile,
  lang: string,
  systemOf: (stationID: number) => number | undefined,
): AgentData {
  if (names.length !== file.agents.length) {
    throw new Error(`agent names do not match: ${names.length} of ${file.agents.length}`);
  }
  const special = new Map(file.names);
  const factionOf = new Map(file.corporations);
  const sites = new Map(
    file.sites.map(([id, systemID]): [number, AgentSite] => {
      const known = siteNames[id];
      return [id, { id, systemID, name: known?.name ?? {}, scan: known?.scan ?? false }];
    }),
  );
  const fields = new Map(
    file.fields.map(([skillID, datacoreID, name]): [number, ResearchField] => [
      skillID,
      { skillID, datacoreID, name },
    ]),
  );
  const fieldsOf = new Map(
    file.research.map(([id, ...skills]) => [
      id!,
      skills.flatMap((skill) => {
        const field = fields.get(skill);
        return field ? [field] : [];
      }),
    ]),
  );

  const agents = file.agents.flatMap(
    ([id, corporationID, place, level, divisionID, type, locates], index): Agent[] => {
      const site = place < 0 ? sites.get(-place) : undefined;
      const systemID = place < 0 ? site?.systemID : systemOf(place);
      if (!systemID) return [];
      const kind = KIND_OF[type] ?? 'event';
      const locator = locates === 1;
      return [
        {
          id,
          name: special.get(id)?.[lang as SdeLang] ?? names[index]!,
          corporationID,
          factionID: factionOf.get(corporationID) ?? 0,
          systemID,
          ...(site ? { site } : { stationID: place }),
          level,
          divisionID,
          kind,
          locator,
          marks: AGENT_MARKS.filter((mark) => (mark === 'locator' ? locator : mark === kind)),
          fields: fieldsOf.get(id) ?? [],
        },
      ];
    },
  );
  return {
    agents,
    byID: new Map(agents.map((agent) => [agent.id, agent])),
    byStation: groupSorted(agents, ({ stationID }) => stationID),
    inSpace: groupSorted(agents, ({ site }) => site?.systemID),
    divisions: new Map(file.divisions),
  };
}
