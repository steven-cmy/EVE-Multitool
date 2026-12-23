import { computed, onMounted, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { pickLocale } from '@/core/sde/locale';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import type { StarbaseData } from '../domain/data';
import { loadStarbaseData } from '../domain/load';

const shared = shallowRef<StarbaseData>();

/** 母星数据，加上按界面语言取名和写数字的函数 */
export function useStarbase() {
  const i18n = useI18n();
  const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
  const error = ref<string>();

  const load = async () => {
    error.value = undefined;
    try {
      shared.value = await loadStarbaseData();
    } catch (e) {
      error.value = (e as Error).message;
    }
  };
  onMounted(load);

  const groupName = (groupID: number): string =>
    pickLocale(shared.value?.groups[groupID], lang.value) || String(groupID);
  const number = (value: number, digits = 0): string =>
    new Intl.NumberFormat(i18n.locale.value, { maximumFractionDigits: digits }).format(value);
  const duration = (hours: number): string =>
    i18n.t('starbase.duration', { days: number(Math.floor(hours / 24)), hours: hours % 24 });

  return { data: shared, error, load, groupName, number, duration };
}
