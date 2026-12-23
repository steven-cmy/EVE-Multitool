import { computed, onMounted, ref, watch } from 'vue';
import { getSystemRow, searchSystems, systemRowName, type SdeSystemSearchRow } from '@/core/industry';
import { listRegions, pickLocale, type SdeRegion } from '@/core/sde';
import type { MarketLocation } from '@/core/capabilities/prices';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { placeKey } from '@/modules/industry/domain/prices';
import { useHubOptions } from '@/modules/industry/store/useHubOptions';

/** 取价地点的下拉选项：平时列五个交易中心，输入文字后能找到任意星系和星域 */
export function usePlaceOptions(location: () => MarketLocation, regionText: (name: string) => string) {
  const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
  const { options: hubs } = useHubOptions();
  const regions = ref<SdeRegion[]>([]);
  const current = ref<SdeSystemSearchRow>();
  const found = ref<SdeSystemSearchRow[]>([]);
  const query = ref('');
  onMounted(async () => {
    regions.value = await listRegions().catch(() => []);
  });
  watch(
    () => location().systemId,
    async (id) => {
      const row = id === undefined ? undefined : await getSystemRow(id).catch(() => undefined);
      if (id === location().systemId) current.value = row;
    },
    { immediate: true },
  );

  let timer: ReturnType<typeof setTimeout> | undefined;
  const search = (text: string) => {
    query.value = text.trim();
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const asked = query.value;
      const rows = asked ? await searchSystems(asked).catch(() => []) : [];
      if (asked === query.value) found.value = rows;
    }, 200);
  };

  const systemOption = (row: SdeSystemSearchRow) => ({
    value: placeKey({ regionId: row[3], systemId: row[0] }),
    label: systemRowName(row, lang.value),
  });
  const regionOption = (region: SdeRegion) => ({
    value: placeKey({ regionId: region.regionID }),
    label: regionText(pickLocale(region.name, lang.value)),
  });
  const hubRows = computed(() => hubs.value.map((hub) => ({ value: `h:${hub.value}`, label: hub.label })));
  /** 当前选中的地点：不在下拉列表里时，选框靠它显示名字 */
  const selected = computed(() => {
    const key = placeKey(location());
    const hub = hubRows.value.find((option) => option.value === key);
    if (hub) return hub;
    if (location().systemId !== undefined) return current.value ? systemOption(current.value) : { value: key, label: '…' };
    const region = regions.value.find((entry) => entry.regionID === location().regionId);
    return region ? regionOption(region) : { value: key, label: '…' };
  });
  const options = computed(() => {
    const text = query.value.toLowerCase();
    // 搜索时只列结果：把当前地点也列进去的话，回车选中的会是它而不是搜到的
    if (text) {
      return [
        ...hubRows.value.filter((hub) => hub.label.toLowerCase().includes(text)),
        ...found.value.map(systemOption),
        ...regions.value
          .filter(
            (region) =>
              region.regionID < 11000000 &&
              [pickLocale(region.name, lang.value), pickLocale(region.name, 'en')].some((name) => name.toLowerCase().includes(text)),
          )
          .slice(0, 10)
          .map(regionOption),
      ];
    }
    return hubRows.value.some((option) => option.value === selected.value.value) ? hubRows.value : [...hubRows.value, selected.value];
  });
  return { options, search, selected };
}
