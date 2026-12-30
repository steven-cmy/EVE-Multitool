import { loadNpcNames, npcStationSystem } from '@/core/sde/npcNames';
import type { EpicArc, EpicArcsFile } from './arcs';
import {
  buildAgentData,
  type AgentData,
  type AgentNamesFile,
  type AgentsFile,
  type SitesFile,
} from './data';

/** 有自己名字文件的语言；其余语言用英文的 */
const NAME_LANGS: readonly string[] = ['zh', 'ja', 'ko'];

const read = async <T>(name: string, fresh = false): Promise<T> => {
  // 注意用 BASE_URL：GitHub Pages 部署在子路径下
  const response = await fetch(
    `${import.meta.env.BASE_URL}sde/${name}.json`,
    fresh ? { cache: 'no-cache' } : undefined,
  );
  if (!response.ok) throw new Error(`SDE ${name}.json missing, run npm run sde:index`);
  return (await response.json()) as T;
};

/** 失败不缓存，下次再试 */
const cached = <T>(load: (key: string) => Promise<T>) => {
  const known = new Map<string, Promise<T>>();
  return (key: string): Promise<T> => {
    const found = known.get(key);
    if (found) return found;
    const pending = load(key).catch((error) => {
      known.delete(key);
      throw error;
    });
    known.set(key, pending);
    return pending;
  };
};

/** 代理人和一种语言的名字。两个文件的顺序要对得上，刚更新过索引时浏览器可能各缓存了一版 */
const loadFiles = cached(async (namesLang) => {
  const both = (fresh: boolean) =>
    Promise.all([
      read<AgentsFile>('agents', fresh),
      read<AgentNamesFile>(`agent-names-${namesLang}`, fresh),
    ]);
  const first = await both(false);
  if (first[0].release === first[1].release) return first;
  const second = await both(true);
  if (second[0].release === second[1].release) return second;
  throw new Error(
    `agents.json (${second[0].release}) and agent names (${second[1].release}) differ`,
  );
});

export const loadAgentData: (lang: string) => Promise<AgentData> = cached(async (lang) => {
  const [[file, names], sites] = await Promise.all([
    loadFiles(NAME_LANGS.includes(lang) ? lang : 'en'),
    import('../data/sites.json').then((module) => module.default as SitesFile),
    loadNpcNames(),
  ]);
  const data = buildAgentData(file, names, sites, lang, npcStationSystem);
  // 只有空间站索引没读到时才会这样
  if (!data.byStation.size) throw new Error('SDE npc-names.json missing, run npm run sde:index');
  return data;
});

/** 代理人 → 英文名，界面是别的语言时搜索也认英文 */
export const loadEnglishNames = async (): Promise<ReadonlyMap<number, string>> => {
  const [{ agents }, { names }] = await loadFiles('en');
  return new Map(agents.map(([id], index) => [id, names[index]!]));
};

const arcs = cached(async () => (await read<EpicArcsFile>('epic-arcs')).arcs);
export const loadEpicArcs = (): Promise<EpicArc[]> => arcs('');
