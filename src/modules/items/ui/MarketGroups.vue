<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { BuildingStore } from '@vicons/tabler';
import {
  getMarketGroupPath,
  getRepresentativeTypes,
  pickLocale,
  pickText,
  type RepresentativeTypes,
  type SdeMarketGroup,
  type SdeType,
} from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import PathCrumbs, { type CrumbItem } from './PathCrumbs.vue';

/** 物品页顶部的「市场 › 各级市场分组」路径 */
const props = defineProps({
  type: {
    type: Object as () => SdeType | undefined,
    default: undefined,
  },
});

const langStore = useLanguageStore();
const lang = computed(() => langStore.getNameLang());
/** 数字格式和说明文字跟随界面语言 */
const uiLang = computed(() => langStore.getShortLocale() ?? 'en');

const loading = ref(true);
const groups = ref<SdeMarketGroup[]>([]);
const representatives = ref<RepresentativeTypes>();

const visible = computed(() => groups.value.length > 0 || Boolean(props.type?.marketGroupID));

const items = computed<CrumbItem[]>(() =>
  groups.value.map((group) => ({
    key: group.marketGroupID,
    name: pickLocale(group.name, lang.value),
    title: pickText(group.description, uiLang.value) || undefined,
    to: { name: 'market-group', params: { marketgroupid: group.marketGroupID } },
    iconId: group.iconID,
    iconTypeId: representatives.value?.byMarketGroup.get(group.marketGroupID),
  })),
);

const load = async () => {
  loading.value = true;
  groups.value = [];
  try {
    const marketGroupID = props.type?.marketGroupID;
    if (marketGroupID) {
      groups.value = await getMarketGroupPath(marketGroupID);
    }
  } catch (error) {
    console.error('SDE query failed:', error);
  } finally {
    loading.value = false;
  }
  getRepresentativeTypes()
    .then((value) => {
      representatives.value = value;
    })
    .catch(() => undefined);
};

watch(() => props.type?.marketGroupID, load, { immediate: true });
</script>

<template>
  <div v-if="loading && type?.marketGroupID" class="data-row-skeleton">
    <n-skeleton text style="width: 24%" />
  </div>
  <PathCrumbs
    v-else-if="visible"
    :label="$t('types.path.market')"
    :root-label="$t('types.market')"
    :root-to="{ name: 'market' }"
    :root-icon="BuildingStore"
    :items="items"
  />
</template>
