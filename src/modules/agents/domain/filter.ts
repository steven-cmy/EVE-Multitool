import type { SecurityClass } from '@/shared/route/security';
import {
  AGENT_KINDS,
  isHidden,
  marksOf,
  type Agent,
  type AgentKind,
  type AgentMark,
  type AgentSite,
} from './data';

export const LEVELS = [1, 2, 3, 4, 5] as const;
export const SECURITIES = ['high', 'low', 'null'] as const;
/** 逐个列出，或合并成一座空间站、一个星系一行 */
export const VIEWS = ['agents', 'stations', 'systems'] as const;
export type AgentView = (typeof VIEWS)[number];

/** 不同的项要同时满足；同一项里有几个值时满足一个就行，空 = 不限 */
export interface AgentFilter {
  q: string;
  locator: boolean;
  /** 只要判断得了而且现在能接的 */
  open: boolean;
  space: boolean;
  /** 活动和教程类也列出来 */
  all: boolean;
  kinds: AgentKind[];
  levels: number[];
  divisions: number[];
  securities: SecurityClass[];
  faction?: number;
  corp?: number;
  station?: number;
  system?: number;
  /** 太空里的一处信标 */
  site?: number;
  /** 从哪个星系算跳数 */
  from?: number;
  view: AgentView;
}

type Query = Record<string, unknown>;

const FLAGS = ['locator', 'open', 'space', 'all'] as const;
const IDS = ['faction', 'corp', 'station', 'system', 'site', 'from'] as const;

const several = <T extends string | number>(value: unknown, allowed: readonly T[]): T[] => {
  const wanted = new Set(String(value ?? '').split(','));
  return allowed.filter((item) => wanted.has(String(item)));
};
const oneID = (value: unknown): number | undefined => {
  const id = Number(value);
  return typeof value === 'string' && Number.isSafeInteger(id) && id > 0 ? id : undefined;
};

/** 数据还没到，不知道有哪些部门：先照网址留着 */
const anyIDs = (value: unknown): number[] =>
  String(value ?? '')
    .split(',')
    .flatMap((item) => oneID(item) ?? []);

/**
 * 网址参数 → 筛选条件；认不出的值忽略
 * @param divisions 有哪些部门；数据还没到时不给
 */
export const parseFilter = (query: Query, divisions?: readonly number[]): AgentFilter => ({
  q: typeof query.q === 'string' ? query.q : '',
  locator: query.locator === '1',
  open: query.open === '1',
  space: query.space === '1',
  all: query.all === '1',
  kinds: several(query.kind, AGENT_KINDS),
  levels: several(query.level, LEVELS),
  divisions: divisions ? several(query.division, divisions) : anyIDs(query.division),
  securities: several(query.sec, SECURITIES),
  faction: oneID(query.faction),
  corp: oneID(query.corp),
  station: oneID(query.station),
  system: oneID(query.system),
  site: oneID(query.site),
  from: oneID(query.from),
  view: VIEWS.find((view) => view === query.view) ?? 'agents',
});

export const filterQuery = (filter: AgentFilter): Record<string, string> => {
  const query: Record<string, string> = {};
  if (filter.q.trim()) query.q = filter.q;
  for (const key of FLAGS) if (filter[key]) query[key] = '1';
  if (filter.kinds.length) query.kind = filter.kinds.join(',');
  if (filter.levels.length) query.level = filter.levels.join(',');
  if (filter.divisions.length) query.division = filter.divisions.join(',');
  if (filter.securities.length) query.sec = filter.securities.join(',');
  for (const key of IDS) if (filter[key]) query[key] = String(filter[key]);
  if (filter.view !== 'agents') query.view = filter.view;
  return query;
};

/** 搜索时不分大小写和全角半角 */
export const plain = (text: string): string => text.normalize('NFKC').toLowerCase();

export interface FilterContext {
  /** 每个代理人可以搜到的文字，已经过 `plain` */
  text: ReadonlyMap<number, string>;
  securityOf: (systemID: number) => SecurityClass | undefined;
  /** 现在能不能接；判断不了的是 undefined */
  isOpen: (agent: Agent) => boolean | undefined;
}

export function filterAgents(
  agents: readonly Agent[],
  filter: AgentFilter,
  { text, securityOf, isOpen }: FilterContext,
): { rows: Agent[]; /** 满足条件但没有列出的活动和教程类 */ hidden: number } {
  const words = plain(filter.q).split(/\s+/).filter(Boolean);
  const { kinds, levels, divisions, securities, faction, corp, station, system, site } = filter;
  const matches = (agent: Agent): boolean => {
    const security = securities.length ? securityOf(agent.systemID) : undefined;
    return (
      (!filter.locator || agent.locator) &&
      (!filter.space || !!agent.site) &&
      (!kinds.length || kinds.includes(agent.kind)) &&
      (!levels.length || levels.includes(agent.level)) &&
      (!divisions.length || divisions.includes(agent.divisionID)) &&
      (!securities.length || (!!security && securities.includes(security))) &&
      (!faction || agent.factionID === faction) &&
      (!corp || agent.corporationID === corp) &&
      (!station || agent.stationID === station) &&
      (!system || agent.systemID === system) &&
      (!site || agent.site?.id === site) &&
      words.every((word) => text.get(agent.id)?.includes(word)) &&
      (!filter.open || isOpen(agent) === true)
    );
  };
  const found = agents.filter(matches);
  // 点名选了种类时，剩下的都是点名要的
  if (filter.all || kinds.length) return { rows: found, hidden: 0 };
  const rows = found.filter((agent) => !isHidden(agent));
  return { rows, hidden: found.length - rows.length };
}

/** 合并后的一行：一座空间站、一处信标或一个星系 */
export interface AgentGroup {
  key: string;
  systemID: number;
  stationID?: number;
  site?: AgentSite;
  count: number;
  /** [等级, 几个]，从高到低 */
  levels: [level: number, count: number][];
  marks: AgentMark[];
  /** 人多的在前 */
  corporations: number[];
}

const tally = <T>(items: readonly T[]): [T, number][] => {
  const counts = new Map<T, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return [...counts];
};

export function groupAgents(
  agents: readonly Agent[],
  view: Exclude<AgentView, 'agents'>,
): AgentGroup[] {
  const groups = new Map<string, Agent[]>();
  for (const agent of agents) {
    const key =
      view === 'systems'
        ? String(agent.systemID)
        : agent.site
          ? `site-${agent.site.id}`
          : String(agent.stationID);
    const group = groups.get(key);
    if (group) group.push(agent);
    else groups.set(key, [agent]);
  }
  return [...groups].map(([key, members]) => {
    const { systemID, stationID, site } = members[0]!;
    return {
      key,
      systemID,
      ...(view === 'stations' ? { stationID, site } : {}),
      count: members.length,
      levels: tally(members.map(({ level }) => level)).sort((a, b) => b[0] - a[0]),
      marks: marksOf(members),
      corporations: tally(members.map(({ corporationID }) => corporationID))
        .sort((a, b) => b[1] - a[1] || a[0] - b[0])
        .map(([id]) => id),
    };
  });
}

/** 点合并后的数量：改成逐个列出这一处的，其他条件不变 */
export const openGroup = ({ systemID, stationID, site }: AgentGroup): Partial<AgentFilter> => ({
  view: 'agents',
  ...(stationID ? { station: stationID } : site ? { site: site.id } : { system: systemID }),
});

/** 按一个值排序，没有值的不管升序降序都排最后；一样的保持原来的顺序 */
export function sortRows<T>(
  rows: readonly T[],
  valueOf: (row: T) => number | undefined,
  descending = false,
): T[] {
  return rows
    .map((row) => [row, valueOf(row)] as const)
    .sort(([, a], [, b]) => {
      if (a === undefined || b === undefined)
        return Number(a === undefined) - Number(b === undefined);
      return a === b ? 0 : a < b === descending ? 1 : -1;
    })
    .map(([row]) => row);
}
