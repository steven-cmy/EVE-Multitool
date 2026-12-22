import { computed, onMounted, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { pickLocale } from '@/core/sde/locale';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { HIGH, isNamedClass, LOW, NULL, POCHVEN } from '../domain/classes';
import type { WormholeData, WormholeSystem } from '../domain/data';
import type { EffectRow } from '../domain/effects';
import { loadWormholeData } from '../domain/load';

const shared = shallowRef<WormholeData>();

/** 虫洞数据，加上按界面语言取名的几个函数 */
export function useWormholes() {
  const i18n = useI18n();
  const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
  const error = ref<string>();

  const load = async () => {
    error.value = undefined;
    try {
      shared.value = await loadWormholeData();
    } catch (e) {
      error.value = (e as Error).message;
    }
  };
  onMounted(load);

  const systemName = (system: WormholeSystem): string =>
    system.names ? pickLocale(system.names, lang.value) : system.name;

  const className = (id: number): string => {
    if (id === HIGH) return i18n.t('wormhole.space.high');
    if (id === LOW) return i18n.t('wormhole.space.low');
    if (id === NULL) return i18n.t('wormhole.space.null');
    if (id === POCHVEN) return i18n.t('wormhole.space.pochven');
    const only = isNamedClass(id) && shared.value?.systems.find((s) => s.classID === id);
    return only ? systemName(only) : `C${id}`;
  };

  const attributeName = (row: EffectRow): string =>
    row.label
      ? i18n.t(`wormhole.attribute.${row.label}`)
      : pickLocale(shared.value?.attributes.get(row.attributeID), lang.value) ||
        String(row.attributeID);

  const number = (value: number, digits = 0): string =>
    new Intl.NumberFormat(i18n.locale.value, { maximumFractionDigits: digits }).format(value);

  return { data: shared, error, load, lang, systemName, className, attributeName, number };
}
