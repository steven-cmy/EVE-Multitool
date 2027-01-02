import { computed, onScopeDispose, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { pickLocale } from '@/core/sde/locale';
import type { Localized } from '@/core/sde/types';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { formatDistance } from '@/shared/orbit/camera';
import { formatQuantity } from '@/shared/price/format';
import {
  type Counts,
  type DungeonList,
  type Kind,
  type Mission,
  type Room,
  type Site,
  type Thing,
  thingsIn,
} from '../domain/data';
import { loadDungeons } from '../domain/load';
import type { Version } from '../domain/versions';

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
  /** 例如：炮台 4 · 箱子 3 */
  const about = (counts: Partial<Record<Kind, number>>) =>
    (['sentry', 'boss', 'box'] as const)
      .filter((kind) => counts[kind])
      .map((kind) => `${kindName(kind)} ${counts[kind]}`)
      .join(' · ');
  /** 例如：3 间 · 炮台 4；没有房间数据时是空的 */
  const size = ({ counts }: Site | Mission) =>
    counts.rooms
      ? [t('dungeon.rooms', { count: counts.rooms }), about(listCounts(counts))]
          .filter(Boolean)
          .join(' · ')
      : '';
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
      thing.kind === 'spawn' ? kindName('spawn') : official(thing.name),
    away: (meters: number) => formatDistance(meters, locale.value),
    about,
    size,
    /** 和同名的其他版本的区别 */
    featureText: ({ row, feature }: Version) => {
      if (!feature) return '';
      if (feature.kind === 'counts') return size(row);
      if (feature.kind === 'same') return t('dungeon.version', { number: feature.number });
      return typeof feature.mark === 'string' ? feature.mark : official(feature.mark);
    },
    number: (value: number) => value.toLocaleString(locale.value),
    /** 不写小数 */
    whole: (value: number) => formatQuantity(value, locale.value),
    /** 体积 */
    cubic: (value: number) => `${formatQuantity(value, locale.value)} m³`,
  };
}

export const roomCounts = (room: Room): Partial<Record<Kind, number>> => {
  const counts: Partial<Record<Kind, number>> = {};
  for (const { kind } of thingsIn(room)) counts[kind] = (counts[kind] ?? 0) + 1;
  return counts;
};
/** 清单里的数换成同一种写法 */
export const listCounts = ({ gates, sentries, boxes }: Counts) => ({
  gate: gates,
  sentry: sentries,
  box: boxes,
});
