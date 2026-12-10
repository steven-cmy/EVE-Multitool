import { computed, onMounted, ref } from 'vue';
import { TRADE_HUBS } from '@/core/capabilities/prices/hubs';
import { getSolarSystem, pickLocale, type SdeSolarSystem } from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';

/** 五个交易中心的下拉选项（星系名随界面语言） */
export function useHubOptions() {
  const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
  const systems = ref<SdeSolarSystem[]>([]);
  onMounted(async () => {
    const rows = await Promise.all(TRADE_HUBS.map((hub) => getSolarSystem(hub.systemId).catch(() => undefined)));
    systems.value = rows.filter((row): row is SdeSolarSystem => Boolean(row));
  });
  const options = computed(() =>
    TRADE_HUBS.map((hub) => {
      const system = systems.value.find((row) => row.solarSystemID === hub.systemId);
      return { value: hub.key, label: system ? pickLocale(system.name, lang.value) : hub.nameEn.split(' ')[0]! };
    }),
  );
  return { options, hubs: TRADE_HUBS };
}
