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
const visible = computed(() => groups.value.length > 0 || Boolean(props.type?.marketGroupID));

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
  <div v-if="loading && type?.marketGroupID" class="data-row-skeleton">
    <n-skeleton text style="width: 24%" />
  </div>
  <nav v-else-if="visible" class="pathbar">
    <RouterLink :to="{ name: 'market' }">{{ $t('types.market') }}</RouterLink>
    <template v-for="group in groups" :key="group.marketGroupID">
      <span class="sep" aria-hidden="true">/</span>
      <n-popover :delay="600" trigger="hover">
        <template #trigger>
          <RouterLink
            :to="{ name: 'market-group', params: { marketgroupid: group.marketGroupID } }"
          >
            {{ groupName(group) }}
          </RouterLink>
        </template>
        {{ groupDescription(group) }}
      </n-popover>
    </template>
    <template v-if="typeName">
      <span class="sep" aria-hidden="true">/</span>
      <span class="current">{{ typeName }}</span>
    </template>
  </nav>
</template>

<style scoped>
.pathbar a {
  color: var(--muted);
  text-decoration: none;
}

.pathbar a:hover {
  color: var(--accent);
}
</style>
