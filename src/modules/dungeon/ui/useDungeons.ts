import { computed, onScopeDispose, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { pickLocale } from '@/core/sde/locale';
import type { Localized } from '@/core/sde/types';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { formatDistance } from '@/shared/orbit/camera';
import type { Counts, DungeonList, Kind, Mission, Room, Site, Thing } from '../domain/data';
import { loadDungeons } from '../domain/load';

/** 站点和任务的清单，全站只读一次 */
export function useDungeons() {
  const list = shallowRef<DungeonList>();
  const error = ref<string>();
  let gone = false;
  onScopeDispose(() => (gone = true));
  const load = async () => {
    error.value = undefined;
    try {
      const next = await loadDungeons();
      if (!gone) list.value = next;
    } catch (reason) {
      if (!gone) error.value = (reason as Error).message;
    }
  };
  void load();
  return { list, error, load };
}

/** 页面上反复用到的写法 */
export function useDungeonText(list: () => DungeonList | undefined) {
  const { t, locale } = useI18n();
  const language = useLanguageStore();
  const lang = computed(() => language.getNameLang());
  const official = (name: Localized | undefined) => pickLocale(name, lang.value);
  const kindName = (kind: Kind) => t(`dungeon.kind.${kind}`);
  const roomName = (index: number) => t('dungeon.room.name', { number: index + 1 });
  return {
    lang,
    official,
    kindName,
    roomName,
    siteKind: (kind: number) => official(list()?.kinds.get(kind)) || t('dungeon.noKind'),
    /** DED 评级比 1 到 5 的难度细，有就写它 */
    difficulty: (row: Site | Mission) =>
      'ded' in row && row.ded ? `DED ${row.ded}/10` : row.level ? String(row.level) : '—',
    thingName: (thing: Thing) =>
      thing.kind === 'spawn'
        ? t('dungeon.spawn.name', { number: thing.number })
        : official(thing.name),
    away: (meters: number) => formatDistance(meters, locale.value),
    /** 例如：炮台 4 · 刷新区 3 */
    about: (counts: Partial<Record<Kind, number>>) =>
      (['spawn', 'sentry', 'boss', 'box'] as const)
        .filter((kind) => counts[kind])
        .map((kind) => `${kindName(kind)} ${counts[kind]}`)
        .join(' · '),
    number: (value: number) => value.toLocaleString(locale.value),
  };
}

export const roomCounts = ({ gates, spawns, items }: Room): Partial<Record<Kind, number>> => {
  const counts: Partial<Record<Kind, number>> = {};
  for (const { kind } of [...gates, ...spawns, ...items]) counts[kind] = (counts[kind] ?? 0) + 1;
  return counts;
};
/** 清单里的数换成同一种写法 */
export const listCounts = ({ gates, sentries, boxes, spawns }: Counts) => ({
  gate: gates,
  sentry: sentries,
  box: boxes,
  spawn: spawns,
});
