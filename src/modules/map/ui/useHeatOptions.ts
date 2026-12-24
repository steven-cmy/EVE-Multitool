import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { CAMP_HEATS } from '../domain/camps';

/** “从哪一档热度起”的选项 */
export function useHeatOptions() {
  const i18n = useI18n();
  return computed(() =>
    CAMP_HEATS.map((value) => {
      const heat = i18n.t(`map.camp.heats.${value}`);
      return {
        value,
        label:
          value === 'high'
            ? heat
            : value === 'faint'
              ? i18n.t('map.camp.anyHeat')
              : i18n.t('map.camp.andAbove', { heat }),
      };
    }),
  );
}
