import { normalizeKills } from './normalize';
import { ensureKillValues } from './killValue';
import type { OnProgress } from './progress';
import { clusterEngagements, type Engagement } from './engagement';
import type { BattleKill, BattleKillmail } from './types';
import type { ZkillQuery } from '@/core/capabilities/kills/zkill';

/** 抓击杀只需要这一个能力，测试里可以用假实现 */
export interface KillSource {
  getKillmails(query: ZkillQuery): Promise<BattleKillmail[]>;
  /** 可选：整段窗口一次取完（后端击杀库）；拿不到完整数据时返回 `undefined`，走分页兜底 */
  getWindow?(
    entity: ZkillQuery['entity'],
    fromMs: number,
    toMs: number,
  ): Promise<BattleKillmail[] | undefined>;
}

const HOUR = 3_600_000;
const PAGE_SIZE = 200;
const MAX_PAGE = 100;

const timeOf = (kill: BattleKillmail) => Date.parse(kill.time);

/** `[from, to]` 跨越的 UTC 月份，从晚到早 */
export function monthsBetween(fromMs: number, toMs: number): { year: number; month: number }[] {
  const out: { year: number; month: number }[] = [];
  const end = new Date(toMs);
  const start = new Date(fromMs);
  let year = end.getUTCFullYear();
  let month = end.getUTCMonth() + 1;
  const startYear = start.getUTCFullYear();
  const startMonth = start.getUTCMonth() + 1;
  while (year > startYear || (year === startYear && month >= startMonth)) {
    out.push({ year, month });
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return out;
}

/**
 * 取某星系 `[from, to]` 内的击杀。
 * zKill 的列表按时间从新到旧分页（每页 200，最多 100 页）且不支持任意起止时间，
 * 所以对每个月先用倍增 + 二分找到第一个"最旧一封不晚于 to"的页，再向旧的方向取到早于 from 为止。
 */
export async function fetchWindow(
  source: KillSource,
  entity: ZkillQuery['entity'],
  fromMs: number,
  toMs: number,
  /** `values: false`：不等估价，由调用方事后补 */
  options: { values?: boolean; onProgress?: OnProgress } = {},
): Promise<BattleKillmail[]> {
  const direct = await source.getWindow?.(entity, fromMs, toMs);
  if (direct) {
    if (options.values !== false) await ensureKillValues(direct, options.onProgress);
    return direct;
  }
  const result: BattleKillmail[] = [];
  let pages = 0;
  for (const { year, month } of monthsBetween(fromMs, toMs)) {
    const page = async (p: number) => {
      const kills = await source.getKillmails({ entity, year, month, page: p });
      pages += 1;
      options.onProgress?.({ stage: 'zkillPages', done: pages, kills: result.length });
      return kills;
    };
    const oldest = (kills: BattleKillmail[]) => timeOf(kills[kills.length - 1]!);
    // 这一页已经没有比 to 更新的击杀，或已经翻过末页
    const reached = (kills: BattleKillmail[]) => kills.length === 0 || oldest(kills) <= toMs;

    const first = await page(1);
    if (first.length === 0) {
      continue;
    }
    let start = first;
    let startPage = 1;
    if (!reached(first)) {
      let low = 1;
      let high = 2;
      let highKills = await page(high);
      while (!reached(highKills) && high < MAX_PAGE) {
        low = high;
        high = Math.min(MAX_PAGE, high * 2);
        highKills = await page(high);
      }
      while (high - low > 1) {
        const mid = Math.floor((low + high) / 2);
        const midKills = await page(mid);
        if (reached(midKills)) {
          high = mid;
          highKills = midKills;
        } else {
          low = mid;
        }
      }
      start = highKills;
      startPage = high;
    }

    if (start.length === 0) {
      continue;
    }
    let kills = start;
    let current = startPage;
    for (;;) {
      for (const kill of kills) {
        const at = timeOf(kill);
        if (at >= fromMs && at <= toMs) {
          result.push(kill);
        }
      }
      const exhausted = kills.length < PAGE_SIZE || current >= MAX_PAGE || oldest(kills) < fromMs;
      if (exhausted) {
        break;
      }
      current += 1;
      kills = await page(current);
      if (kills.length === 0) {
        break;
      }
    }
  }
  return result;
}

export const fetchSystemWindow = (
  source: KillSource,
  systemID: number,
  fromMs: number,
  toMs: number,
  onProgress?: OnProgress,
): Promise<BattleKillmail[]> =>
  fetchWindow(source, { type: 'systemID', id: systemID }, fromMs, toMs, { onProgress });

export interface DiscoverInput {
  systemID: number;
  /** 时间点（毫秒） */
  atMs: number;
  /** 优先选包含这封击杀的遭遇（从一封 KB 出发时用） */
  focusKillID?: number;
}

export interface DiscoverOptions {
  /** 初始窗口：时间点前后各多少毫秒 */
  windowMs?: number;
  /** 遭遇碰到窗口边缘时最多向外扩几次 */
  maxExtensions?: number;
  now?: () => number;
  onProgress?: OnProgress;
}

export interface DiscoverResult {
  kills: BattleKill[];
  engagements: Engagement[];
  isolated: BattleKill[];
  /** 选中的遭遇 ID（时间点最近的一个）；窗口里没有遭遇时为 undefined */
  selectedID?: number;
  fromMs: number;
  toMs: number;
}

const EDGE_MS = 10 * 60_000;

/** 选中包含焦点击杀、否则离时间点最近的遭遇 */
export function pickEngagement(
  engagements: Engagement[],
  atMs: number,
  focusKillID?: number,
): Engagement | undefined {
  if (focusKillID !== undefined) {
    const hit = engagements.find((e) => e.kills.some((kill) => kill.killmailID === focusKillID));
    if (hit) {
      return hit;
    }
  }
  const distance = (e: Engagement) => {
    const start = Date.parse(e.startedAt);
    const end = Date.parse(e.endedAt);
    return atMs < start ? start - atMs : atMs > end ? atMs - end : 0;
  };
  return [...engagements].sort((a, b) => distance(a) - distance(b) || a.id - b.id)[0];
}

/**
 * 星系 + 时间点 → 该星系附近时间窗内的所有遭遇。
 * 选中的遭遇如果贴着窗口边缘（说明战斗还在继续），就把那一侧的窗口再扩一小时重取。
 */
export async function discoverEngagements(
  source: KillSource,
  input: DiscoverInput,
  options: DiscoverOptions = {},
): Promise<DiscoverResult> {
  const windowMs = options.windowMs ?? HOUR;
  const maxExtensions = options.maxExtensions ?? 3;
  const now = (options.now ?? Date.now)();
  let fromMs = input.atMs - windowMs;
  let toMs = Math.min(input.atMs + windowMs, now);

  for (let round = 0; ; round += 1) {
    options.onProgress?.({
      stage: 'window',
      done: round + 1,
      label: String(input.systemID),
    });
    const raw = await fetchSystemWindow(source, input.systemID, fromMs, toMs, options.onProgress);
    const kills = normalizeKills(raw);
    const clustered = clusterEngagements(kills);
    const { engagements } = clustered;
    let { isolated } = clustered;
    // 用户指定的那封击杀单独一封时，也给它一个只含这一封的遭遇，作为战斗层的起点
    const lone = isolated.find((kill) => kill.killmailID === input.focusKillID);
    if (lone && !engagements.some((e) => e.kills.some((k) => k.killmailID === lone.killmailID))) {
      engagements.push({
        id: lone.killmailID,
        solarSystemID: lone.solarSystemID,
        startedAt: lone.time,
        endedAt: lone.time,
        kills: [lone],
      });
      engagements.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id - b.id);
      isolated = isolated.filter((kill) => kill !== lone);
    }
    const selected = pickEngagement(engagements, input.atMs, input.focusKillID);

    const touchesStart = !!selected && Date.parse(selected.startedAt) - fromMs < EDGE_MS;
    const touchesEnd = !!selected && toMs - Date.parse(selected.endedAt) < EDGE_MS && toMs < now;
    if (round < maxExtensions && (touchesStart || touchesEnd)) {
      if (touchesStart) {
        fromMs -= HOUR;
      }
      if (touchesEnd) {
        toMs = Math.min(toMs + HOUR, now);
      }
      continue;
    }
    return { kills, engagements, isolated, selectedID: selected?.id, fromMs, toMs };
  }
}

/** 从输入里取出 killmail ID：纯数字、zKill 的 `/kill/{id}/` 链接、ESI 的 `/killmails/{id}/{hash}/` 链接 */
export function parseKillInput(text: string): number | undefined {
  const value = text.trim();
  const match =
    /^(\d+)$/.exec(value) ??
    /zkillboard\.com\/kill\/(\d+)/i.exec(value) ??
    /\/killmails\/(\d+)\//i.exec(value);
  const id = match ? Number(match[1]) : NaN;
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

/** 解析 UTC 时间：`2026-12-01 18:30`、`2026-12-01T18:30Z`、`202612011830` */
export function parseUtcTime(text: string): number | undefined {
  const value = text.trim();
  const compact = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(value);
  const loose = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?Z?$/.exec(value);
  const parts = compact ?? loose;
  if (!parts) {
    return undefined;
  }
  const [year, month, day, hour, minute, second] = parts.slice(1).map((v) => Number(v ?? 0)) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const ms = Date.UTC(year, month - 1, day, hour, minute, second ?? 0);
  const check = new Date(ms);
  const valid =
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day &&
    check.getUTCHours() === hour &&
    check.getUTCMinutes() === minute;
  return valid ? ms : undefined;
}

/**
 * 多个源击杀：每个各自按星系和时间取窗口，击杀合并去重后重新聚类。
 * 选中的遭遇是第一个输入所在的那个；其余输入的击杀即使单独一封也有自己的遭遇。
 */
export async function discoverAll(
  source: KillSource,
  inputs: DiscoverInput[],
  options: DiscoverOptions = {},
): Promise<DiscoverResult> {
  const results: DiscoverResult[] = [];
  const { onProgress } = options;
  let fetched = 0;
  for (const [index, input] of inputs.entries()) {
    // 几个源击杀时，读窗口的进度按第几个目标报
    const inner: OnProgress | undefined =
      onProgress && inputs.length > 1
        ? (info) =>
            onProgress(
              info.stage === 'window'
                ? { ...info, done: index + 1, total: inputs.length, kills: fetched }
                : info,
            )
        : onProgress;
    const result = await discoverEngagements(source, input, { ...options, onProgress: inner });
    fetched += result.kills.length;
    results.push(result);
  }
  if (results.length === 1) return results[0]!;
  const byId = new Map<number, BattleKill>();
  for (const result of results) for (const kill of result.kills) byId.set(kill.killmailID, kill);
  const kills = [...byId.values()].sort(
    (a, b) => Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID,
  );
  const clustered = clusterEngagements(kills);
  const { engagements } = clustered;
  let { isolated } = clustered;
  for (const input of inputs) {
    const lone = isolated.find((kill) => kill.killmailID === input.focusKillID);
    if (!lone) continue;
    engagements.push({
      id: lone.killmailID,
      solarSystemID: lone.solarSystemID,
      startedAt: lone.time,
      endedAt: lone.time,
      kills: [lone],
    });
    isolated = isolated.filter((kill) => kill !== lone);
  }
  engagements.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id - b.id);
  const first = inputs[0]!;
  const selected = pickEngagement(engagements, first.atMs, first.focusKillID);
  return {
    kills,
    engagements,
    isolated,
    selectedID: selected?.id,
    fromMs: Math.min(...results.map((r) => r.fromMs)),
    toMs: Math.max(...results.map((r) => r.toMs)),
  };
}

/** 区间统计最多覆盖多久：免得一次把 zKill 翻个底朝天 */
export const MAX_RANGE_MS = 72 * HOUR;

/**
 * 传统的"星系 + 时间区间"：所有给定星系在这段时间里的全部击杀，不追击、不判定相关性。
 * 遭遇仍按星系和地点划分，方便逐处查看；汇总单元由调用方用全部击杀生成。
 */
export async function discoverRange(
  source: KillSource,
  systemIDs: number[],
  fromMs: number,
  toMs: number,
  onProgress?: OnProgress,
): Promise<DiscoverResult> {
  const byId = new Map<number, BattleKill>();
  const systems = [...new Set(systemIDs)];
  for (const [index, systemID] of systems.entries()) {
    onProgress?.({
      stage: 'window',
      done: index + 1,
      total: systems.length,
      kills: byId.size,
      label: String(systemID),
    });
    const raw = await fetchSystemWindow(source, systemID, fromMs, toMs, onProgress);
    for (const kill of normalizeKills(raw)) {
      byId.set(kill.killmailID, kill);
    }
  }
  const kills = [...byId.values()].sort(
    (a, b) => Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID,
  );
  const { engagements, isolated } = clusterEngagements(kills);
  const biggest = [...engagements].sort(
    (a, b) => b.kills.length - a.kills.length || a.id - b.id,
  )[0];
  return { kills, engagements, isolated, selectedID: biggest?.id, fromMs, toMs };
}

/** 一个联盟或军团：zKill 的实体过滤 */
export interface CampaignParty {
  type: 'allianceID' | 'corporationID';
  id: number;
}

const involves = (
  who: { allianceID?: number; corporationID?: number },
  party: CampaignParty,
): boolean => (party.type === 'allianceID' ? who.allianceID : who.corporationID) === party.id;

/**
 * 战役：以一方（联盟或军团）的视角，取一段时间内它在全宇宙的全部击杀；
 * 指定对手时，只留下双方互相交手的击杀（一方是受害者、另一方在攻击者里）。
 * 取数只用这一方的 zKill 列表，不追击、不跨星系再搜。
 */
export async function discoverCampaign(
  source: KillSource,
  party: CampaignParty,
  opponent: CampaignParty | undefined,
  fromMs: number,
  toMs: number,
  onProgress?: OnProgress,
): Promise<DiscoverResult> {
  onProgress?.({ stage: 'window', done: 0 });
  const raw = await fetchWindow(source, { type: party.type, id: party.id }, fromMs, toMs, {
    onProgress,
  });
  let kills = normalizeKills(raw);
  if (opponent) {
    kills = kills.filter(
      (kill) =>
        (involves(kill.victim, party) && kill.attackers.some((a) => involves(a, opponent))) ||
        (involves(kill.victim, opponent) && kill.attackers.some((a) => involves(a, party))),
    );
  }
  kills.sort((a, b) => Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID);
  const { engagements, isolated } = clusterEngagements(kills);
  const biggest = [...engagements].sort(
    (a, b) => b.kills.length - a.kills.length || a.id - b.id,
  )[0];
  return { kills, engagements, isolated, selectedID: biggest?.id, fromMs, toMs };
}
