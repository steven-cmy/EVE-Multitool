<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { getMarketGroupPath, pickLocale, type SdeMarketGroup, type SdeType } from '@/api/sde';
import { useLanguageStore } from '@/stores/LanguageStore';

const props = defineProps({
  type: {
    type: Object as () => SdeType | undefined,
    default: undefined,
  },
});

const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const loading = ref(true);
const groups = ref<SdeMarketGroup[]>([]);

const groupName = (group: SdeMarketGroup) => pickLocale(group.name, lang.value);
const groupDescription = (group: SdeMarketGroup) => pickLocale(group.description, lang.value);
const typeName = computed(() => (props.type ? pickLocale(props.type.name, lang.value) : ''));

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
};

watch(() => props.type?.marketGroupID, load, { immediate: true });
</script>
<template>
  <div v-if="loading"><n-skeleton text style="width: 30%"></n-skeleton></div>
  <n-breadcrumb v-else separator=">">
    <n-breadcrumb-item>
      <!-- 市场分组浏览不在本次范围内，暂时不可点击 -->
      <RouterLink to="#">{{ $t('types.market') }}</RouterLink>
    </n-breadcrumb-item>
    <n-breadcrumb-item v-for="group in groups" :key="group.marketGroupID">
      <n-popover :delay="1000" trigger="hover">
        <template #trigger>
          <RouterLink to="#">{{ groupName(group) }}</RouterLink>
        </template>
        <span>{{ groupDescription(group) }}</span>
      </n-popover>
    </n-breadcrumb-item>
    <n-breadcrumb-item v-if="typeName">{{ typeName }}</n-breadcrumb-item>
  </n-breadcrumb>
</template>
