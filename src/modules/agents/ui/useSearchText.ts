import { computed, shallowRef, watch } from 'vue';
import { npcEntityName, stationNames } from '@/core/sde/npcNames';
import type { Localized, SdeLang } from '@/core/sde/types';
import type { Agent, AgentData } from '../domain/data';
import { plain } from '../domain/filter';
import { loadEnglishNames } from '../domain/load';
import { useSystems } from '@/shared/location/useSystems';

/**
 * 每个代理人可以搜到的文字：名字、军团、空间站或信标、星系、科研领域，当前语言和英文都有。
 * 数据到齐后算一次，之后每次输入直接用。
 */
export function useSearchText(
  data: () => AgentData | undefined,
  lang: () => string,
  /** 有没有在搜；没有时不下载英文名 */
  searching: () => boolean,
) {
  const { systemName } = useSystems();
  const english = shallowRef<ReadonlyMap<number, string>>(new Map());
  // 读不到时只是不能用英文名搜
  const loadEnglish = async () => {
    english.value = await loadEnglishNames().catch(() => new Map<number, string>());
  };
  watch(
    [lang, searching],
    ([value, on]) => {
      if (on && value !== 'en' && !english.value.size) void loadEnglish();
    },
    { immediate: true },
  );

  return computed<ReadonlyMap<number, string>>(() => {
    const inLang = lang();
    const both = (names: Localized | undefined) => [names?.[inLang as SdeLang], names?.en];
    const known = new Map<string, string>();
    const once = (key: string, make: () => (string | undefined)[]) => {
      let text = known.get(key);
      if (text === undefined) known.set(key, (text = plain(make().filter(Boolean).join('\n'))));
      return text;
    };
    const textOf = ({ id, name, corporationID, stationID, site, systemID, fields }: Agent) =>
      [
        plain(`${name}\n${english.value.get(id) ?? ''}`),
        once(`corporation-${corporationID}`, () => [
          npcEntityName(corporationID, inLang),
          npcEntityName(corporationID, 'en'),
        ]),
        site
          ? once(`site-${site.id}`, () => both(site.name))
          : once(`station-${stationID}`, () => both(stationNames(stationID))),
        once(`system-${systemID}`, () => [systemName(systemID), systemName(systemID, 'en')]),
        ...fields.map((field) => once(`field-${field.skillID}`, () => both(field.name))),
      ].join('\n');
    return new Map((data()?.agents ?? []).map((agent) => [agent.id, textOf(agent)]));
  });
}
