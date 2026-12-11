import { ESI_BASE } from './constants';
import { fetchEntityNames } from './names';
import { esiFetch } from './rateLimit';

/** 联盟或军团：zKill 按它们取击杀时需要知道是哪一种 */
export interface Organization {
  type: 'allianceID' | 'corporationID';
  id: number;
  name: string;
}

interface UniverseIds {
  alliances?: { id: number; name: string }[];
  corporations?: { id: number; name: string }[];
}

const cache = new Map<string, Organization | null>();

/** 链接里直接带着类别和 ID：zKillboard、EVE Who 等的 `/alliance/ID/`、`/corporation/ID/` */
function fromLink(text: string): { type: Organization['type']; id: number } | undefined {
  const match = /\/(alliance|corporation)\/(\d+)/i.exec(text);
  if (!match) return undefined;
  return {
    type: match[1]!.toLowerCase() === 'alliance' ? 'allianceID' : 'corporationID',
    id: Number(match[2]),
  };
}

/**
 * 把用户输入变成联盟或军团：
 * - 纯数字：走 `POST /universe/names` 看它是联盟还是军团；
 * - 带 `/alliance/ID`、`/corporation/ID` 的链接：直接取；
 * - 其他当作名称，用 `POST /universe/ids` 做精确匹配（只返回完全相同的名称）。
 * 找不到返回 undefined。结果只放内存。
 */
export async function resolveOrganization(input: string): Promise<Organization | undefined> {
  const text = input.trim();
  if (!text) return undefined;
  const key = text.toLowerCase();
  if (cache.has(key)) return cache.get(key) ?? undefined;

  let found: Organization | undefined;
  const link = fromLink(text);
  const numeric = /^\d+$/.test(text) ? Number(text) : link?.id;
  if (numeric && Number.isSafeInteger(numeric)) {
    const rows = await fetchEntityNames([numeric]);
    const row = rows.find((candidate) => candidate.id === numeric);
    if (row && (row.category === 'alliance' || row.category === 'corporation')) {
      found = {
        type: row.category === 'alliance' ? 'allianceID' : 'corporationID',
        id: row.id,
        name: row.name,
      };
    }
  } else {
    const response = await esiFetch(`${ESI_BASE}/universe/ids`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([text]),
    });
    if (!response.ok) throw new Error(`ESI ids request failed: HTTP ${response.status}`);
    const data = (await response.json()) as UniverseIds;
    const alliance = data.alliances?.[0];
    const corporation = data.corporations?.[0];
    if (alliance) found = { type: 'allianceID', id: alliance.id, name: alliance.name };
    else if (corporation) found = { type: 'corporationID', id: corporation.id, name: corporation.name };
  }
  cache.set(key, found ?? null);
  return found;
}

export const resetOrganizationCache = (): void => cache.clear();
