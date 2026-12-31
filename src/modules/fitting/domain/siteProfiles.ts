import type { Localized } from '@/core/sde/types';
import type { DamageShares } from './damageProfiles';

/** 从副本地图送来的伤害预设：某个副本的一波，或者叠加的几波。只有四种伤害的占比 */
export type SiteWave = number | 'sentries' | 'later' | 'unknown';
export interface SiteProfile {
  /** 副本名，各语言都存，切换语言后跟着变 */
  site: Localized;
  /** 第几间，从 1 数；只有一间的没有 */
  room?: number;
  /** 第几波，0 是进场时已经在的；整间一起的是 all */
  waves: SiteWave[] | 'all';
  /** 电磁、热能、动能、爆炸，加起来是 1 */
  damage: DamageShares;
}
export interface SavedSiteProfile extends SiteProfile {
  id: string;
}

const STORAGE_KEY = 'fitting-site-profiles';
export const SITE_PREFIX = 'site:';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const isProfile = (row: unknown): row is SavedSiteProfile =>
  isRecord(row) &&
  typeof row.id === 'string' &&
  isRecord(row.site) &&
  (row.waves === 'all' || Array.isArray(row.waves)) &&
  Array.isArray(row.damage) &&
  row.damage.length === 4 &&
  row.damage.every(Number.isFinite);

export function readSiteProfiles(): SavedSiteProfile[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(rows) ? rows.filter(isProfile) : [];
  } catch {
    return [];
  }
}
const write = (rows: readonly SavedSiteProfile[]) =>
  localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));

const nameKey = ({ site, room, waves }: SiteProfile) => JSON.stringify([site.en, room, waves]);

/** 存一个预设，返回预设键；同一个副本的同几波再送一次是更新。存不下时抛错 */
export function saveSiteProfile(profile: SiteProfile): string {
  const rows = readSiteProfiles();
  const old = rows.find((row) => nameKey(row) === nameKey(profile));
  const next = 1 + Math.max(0, ...rows.map(({ id }) => Number(id) || 0));
  const id = old?.id ?? String(next);
  write([{ ...profile, id }, ...rows.filter((row) => row !== old)]);
  return SITE_PREFIX + id;
}
export const removeSiteProfile = (key: string) =>
  write(readSiteProfiles().filter(({ id }) => SITE_PREFIX + id !== key));
