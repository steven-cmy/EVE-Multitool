import { onMounted, shallowRef } from 'vue';
import { pickLocale } from '@/core/sde/locale';
import { getType } from '@/core/sde/queries';
import type { Localized } from '@/core/sde/types';
import { PLANET_TYPES } from '../domain/filter';

const shortNames = (names: Localized): Localized =>
  Object.fromEntries(
    Object.entries(names).map(([lang, name]) => [
      lang,
      /[（(](.+?)[)）]/.exec(name)?.[1] ?? name,
    ]),
  );

/** 行星类型的短名：SDE 里写作 "Planet (Gas)"，只取括号里的部分 */
export function usePlanetNames(lang: () => string) {
  const names = shallowRef(new Map<number, Localized>());
  onMounted(async () => {
    const types = await Promise.all(PLANET_TYPES.map((id) => getType(id).catch(() => undefined)));
    names.value = new Map(
      types.flatMap((type) => (type ? [[type.typeID, shortNames(type.name)] as const] : [])),
    );
  });
  return (id: number): string => pickLocale(names.value.get(id), lang()) || String(id);
}
