import { ref, shallowRef } from 'vue';
import { getCachedStationName, isStructureId, resolveStationNames } from '@/core/esi/names';
import { loadSystemsIndex } from './industry';
import { pickLocale } from './locale';
import type { Localized, SdeLang } from './types';

/**
 * NPC 空间站、NPC 军团和势力在各语言下的名称（public/sde/npc-names.json，由 scripts/npcNames.mjs 从 SDE 生成）。
 *
 * ESI 的名称只有英文，所以官方名称都从这里取；玩家的军团、联盟、角色和建筑没有译名，仍用 ESI。
 * `npcEntityName` 和 `stationName` 直接写在 `computed` 或模板里：索引读到后、切换语言后会自动更新。
 */
interface NpcNamesFile {
  corporations: [number, Localized][];
  factions: [number, Localized][];
  operations: [number, Localized][];
  /** [stationID, 星系, 行星序号, 卫星序号, 军团, 业务]，没有的是 0 */
  stations: [number, number, number, number, number, number][];
  /** [stationID, 所绕天体的专名, 1 = 还要接上卫星序号] */
  orbits: [number, Localized, 1?][];
}

interface NpcNames {
  entities: ReadonlyMap<number, Localized>;
  operations: ReadonlyMap<number, Localized>;
  stations: ReadonlyMap<number, NpcNamesFile['stations'][number]>;
  orbits: ReadonlyMap<number, NpcNamesFile['orbits'][number]>;
  systems: ReadonlyMap<number, Localized>;
}

export const SDE_LANGS: readonly SdeLang[] = ['en', 'de', 'es', 'fr', 'ja', 'ko', 'ru', 'zh'];

/**
 * 拼天体名用的词，德语和俄语客户端用英文：
 * https://developers.eveonline.com/docs/guides/staticdata/#celestial-names
 */
export const CELESTIAL_WORDS = {
  star: {
    en: 'Star',
    de: 'Stern',
    fr: 'Étoile',
    ja: '恒星',
    ko: '항성',
    ru: 'Звезда',
    es: 'Estrella',
    zh: '恒星',
  },
  moon: { en: 'Moon', fr: 'Lune', ja: '衛星', ko: '위성', es: 'Luna', zh: '卫星' },
  belt: {
    en: 'Asteroid Belt',
    fr: "Ceinture d'astéroïdes",
    ja: 'アステロイドベルト',
    ko: '소행성 벨트',
    es: 'Cinturón de asteroides',
    zh: '小行星带',
  },
  gate: {
    en: 'Stargate',
    fr: 'Portail stellaire',
    ja: 'スターゲート',
    ko: '스타게이트',
    es: 'Portal estelar',
    zh: '星门',
  },
} satisfies Record<string, Localized>;

const ROMAN: [number, string][] = [
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];

/** 行星序号的罗马数字（目前最大 18） */
export const toRoman = (value: number): string => {
  let rest = value;
  let out = '';
  for (const [step, letters] of ROMAN) {
    for (; rest >= step; rest -= step) out += letters;
  }
  return out;
};

/** ID 范围见 https://developers.eveonline.com/docs/guides/id-ranges/ */
export const isNpcCorporation = (id: number): boolean => id >= 1_000_000 && id < 2_000_000;
export const isFaction = (id: number): boolean => id >= 500_000 && id < 600_000;
export const isNpcStation = (id: number): boolean => id >= 60_000_000 && id < 64_000_000;

const index = shallowRef<NpcNames>();
/** ESI 补查到的站名不是响应式的，查到后加一 */
const fallbackVersion = ref(0);
const composed = new Map<number, Localized>();
let pending: Promise<void> | undefined;
/** 失败后过一阵才自动重试，免得每次渲染都发请求 */
let retryAt = 0;
const RETRY_MS = 60_000;

const read = async (): Promise<void> => {
  const [response, systems] = await Promise.all([
    fetch(`${import.meta.env.BASE_URL}sde/npc-names.json`),
    loadSystemsIndex(),
  ]);
  if (!response.ok) throw new Error('SDE npc-names.json missing, run npm run sde:index');
  const file = (await response.json()) as NpcNamesFile;
  composed.clear();
  index.value = {
    entities: new Map([...file.corporations, ...file.factions]),
    operations: new Map(file.operations),
    stations: new Map(file.stations.map((row) => [row[0], row])),
    orbits: new Map(file.orbits.map((row) => [row[0], row])),
    systems: new Map(
      systems.systems.map((row) => [row[0], { ...row[5], en: row[1], zh: row[2] || row[1] }]),
    ),
  };
};

/** 读索引；读不到时不抛出，名称退回 ESI 的英文 */
export const loadNpcNames = (): Promise<void> => {
  if (!index.value && !pending && Date.now() >= retryAt) {
    pending = read()
      .catch((error: unknown) => {
        retryAt = Date.now() + RETRY_MS;
        console.warn('NPC name index failed:', (error as Error)?.message);
      })
      .finally(() => (pending = undefined));
  }
  return pending ?? Promise.resolve();
};

/** NPC 军团或势力的名称；不是 NPC、索引还没读到时是 undefined，调用方再用 ESI 的名称 */
export const npcEntityName = (id: number | undefined, lang: string): string | undefined => {
  if (!id || !(isNpcCorporation(id) || isFaction(id))) return undefined;
  if (!index.value) void loadNpcNames();
  return pickLocale(index.value?.entities.get(id), lang) || undefined;
};

/** 名称完全相同（任一语言，不分大小写）的 NPC 军团；先调 `loadNpcNames` */
export const npcCorporationsNamed = (name: string): number[] => {
  const wanted = name.trim().toLowerCase();
  return [...(index.value?.entities ?? [])]
    .filter(
      ([id, names]) =>
        isNpcCorporation(id) &&
        Object.values(names).some((text) => text?.toLowerCase() === wanted),
    )
    .map(([id]) => id);
};

const compose = (data: NpcNames, id: number): Localized | undefined => {
  const row = data.stations.get(id);
  if (!row) return undefined;
  const [, systemID, planet, moon, corporationID, operationID] = row;
  const system = data.systems.get(systemID);
  const corporation = data.entities.get(corporationID);
  const operation = data.operations.get(operationID);
  if (!system || !corporation || (operationID && !operation)) return undefined;
  const special = data.orbits.get(id);
  const inLang = (names: Localized, lang: SdeLang) => names[lang] ?? names.en ?? '';
  const nameIn = (lang: SdeLang): string => {
    let orbit = special
      ? inLang(special[1], lang)
      : `${inLang(system, lang)}${planet ? ` ${toRoman(planet)}` : ''}`;
    if (moon && (!special || special[2])) {
      orbit += ` - ${inLang(CELESTIAL_WORDS.moon, lang)} ${moon}`;
    }
    return `${orbit} - ${inLang(corporation, lang)}${operation ? ` ${inLang(operation, lang)}` : ''}`;
  };
  return Object.fromEntries(SDE_LANGS.map((lang) => [lang, nameIn(lang)]));
};

/** NPC 空间站在各语言下的全名；索引里没有时只有 ESI 查到过的英文名（见 `loadStationNames`） */
export const stationNames = (id: number | undefined): Localized | undefined => {
  if (!id || isStructureId(id)) return undefined;
  const data = index.value;
  if (!data && isNpcStation(id)) void loadNpcNames();
  if (data && !composed.has(id)) {
    const names = compose(data, id);
    if (names) composed.set(id, names);
  }
  const names = composed.get(id);
  if (names) return names;
  void fallbackVersion.value;
  const name = getCachedStationName(id);
  return name ? { en: name } : undefined;
};

/** NPC 空间站的全名 */
export const stationName = (id: number | undefined, lang: string): string | undefined =>
  pickLocale(stationNames(id), lang) || undefined;

/**
 * 按名称或 ID 搜 NPC 空间站，返回 ID。每个词都要出现在同一种语言的站名里；
 * `4-4` 这样的词表示第 4 颗行星的第 4 颗卫星。索引读不到时抛出。
 */
export async function searchStations(query: string, limit = 20): Promise<number[]> {
  await loadNpcNames();
  const data = index.value;
  if (!data) throw new Error('NPC name index is not available');
  const words = query.toLowerCase().split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
  if (!words.length) return [];
  if (words.length === 1 && data.stations.has(Number(words[0]))) return [Number(words[0])];
  const isSpot = (word: string) => /^\d+-\d+$/.test(word);
  const spots = words.filter(isSpot);
  const texts = words.filter((word) => !isSpot(word));
  const found: { id: number; rank: number; length: number }[] = [];
  for (const [id, row] of data.stations) {
    if (spots.some((spot) => spot !== `${row[2]}-${row[3]}`)) continue;
    const names = Object.values(stationNames(id) ?? {}).map((name) => name.toLowerCase());
    const matched = names.filter((name) => texts.every((word) => name.includes(word)));
    if (!matched.length) continue;
    const rank = matched.some((name) => name.startsWith(texts[0] ?? '')) ? 0 : 1;
    found.push({ id, rank, length: Math.min(...matched.map((name) => name.length)) });
  }
  return found
    .sort((a, b) => a.rank - b.rank || a.length - b.length || a.id - b.id)
    .slice(0, limit)
    .map(({ id }) => id);
}

/** NPC 空间站所在的星系；索引还没读到或没有这座空间站时是 undefined */
export const npcStationSystem = (id: number): number | undefined =>
  index.value?.stations.get(id)?.[1];

/** 显示一批空间站之前调用：读索引，索引里没有的（刚加的站、索引太旧）再向 ESI 查英文名 */
export async function loadStationNames(ids: Iterable<number>): Promise<void> {
  const wanted = [...new Set(ids)].filter((id) => id > 0 && !isStructureId(id));
  if (wanted.length === 0) return;
  await loadNpcNames();
  const missing = wanted.filter((id) => !index.value?.stations.has(id));
  if (missing.length === 0) return;
  await resolveStationNames(missing);
  fallbackVersion.value += 1;
}

/** 测试用 */
export const resetNpcNames = (): void => {
  index.value = undefined;
  pending = undefined;
  retryAt = 0;
  composed.clear();
};
