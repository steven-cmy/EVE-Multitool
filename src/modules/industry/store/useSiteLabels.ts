import { computed, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useTypeNames } from '@/shared/type/useTypeNames';
import { isPlayerSite, type SiteFamily } from '@/modules/industry/domain/site';
import { useSiteStore } from '@/modules/industry/store/SiteStore';

/** 没有具体空间站时用的外观 */
const NPC_RENDER_TYPE_ID = 1529;

/** 示意图上的设施名、设施图和“材料来源位置” */
export function useSiteLabels(family: () => SiteFamily, systemLabel: Ref<string>) {
  const i18n = useI18n();
  const { nameOf } = useTypeNames();
  const store = useSiteStore();
  const site = computed(() => store.siteOf(family()));
  const facilityLabel = computed(() => {
    if (site.value.name) return site.value.name;
    const kind = isPlayerSite(site.value) && site.value.typeId ? nameOf(site.value.typeId) : i18n.t('industry.facilityNpc');
    return systemLabel.value ? `${systemLabel.value} - ${kind}` : kind;
  });
  const facilityTypeID = computed(() => site.value.typeId ?? NPC_RENDER_TYPE_ID);
  const stockLabel = computed(() =>
    site.value.id !== undefined && store.owner.stockScope === 'site' ? i18n.t('industry.itemHangar') : i18n.t('industry.site.stockAll'),
  );
  return { facilityLabel, facilityTypeID, stockLabel };
}
