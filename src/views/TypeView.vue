<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { getType, pickLocale, type SdeType } from '@/api/sde';
import MarketGroups from '@/components/Type/MarketGroups.vue';
import CategoryGroup from '@/components/Type/CategoryGroup.vue';
import TypeImage from '@/components/Type/TypeImage.vue';
import TypeAttributes from '@/components/Type/TypeAttributes.vue';
import TypeRawData from '@/components/Type/TypeRawData.vue';
import { useLanguageStore } from '@/stores/LanguageStore';

const props = defineProps({
  typeid: String,
});

const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const loading = ref(true);
const error = ref<string>();
const notFound = ref(false);
const type = ref<SdeType>();

const name = computed(() => (type.value ? pickLocale(type.value.name, lang.value) : ''));

const load = async () => {
  loading.value = true;
  error.value = undefined;
  notFound.value = false;
  type.value = undefined;
  const id = Number(props.typeid);
  if (!Number.isFinite(id)) {
    notFound.value = true;
    loading.value = false;
    return;
  }
  try {
    const entry = await getType(id);
    if (!entry) {
      notFound.value = true;
      return;
    }
    type.value = entry;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
};

watch(() => props.typeid, load, { immediate: true });
</script>

<template>
  <n-result v-if="error" status="error" :title="$t('types.loadFailed')" :description="error" />
  <n-result
    v-else-if="notFound"
    status="404"
    :title="$t('types.notFound.title')"
    :description="$t('types.notFound.description')"
  />
  <template v-else>
    <div class="type-paths">
      <CategoryGroup :type="type" />
      <MarketGroups :type="type" />
    </div>

    <section class="panel">
      <header class="panel-head type-panel-head">
        <div class="type-head">
          <span class="type-avatar">
            <n-skeleton v-if="loading || !type" height="56px" width="56px" />
            <TypeImage v-else :typeid="type.typeID" />
          </span>
          <div class="type-titles">
            <n-skeleton v-if="loading" text style="width: 14rem" />
            <template v-else-if="type">
              <h1>{{ name }}</h1>
              <div class="type-meta">
                <span class="chip">{{ $t('types.chip.type', { id: type.typeID }) }}</span>
                <span v-if="type.groupID" class="chip">{{ $t('types.chip.group', { id: type.groupID }) }}</span>
                <span v-if="type.marketGroupID" class="chip">{{ $t('types.chip.market', { id: type.marketGroupID }) }}</span>
                <span v-if="type.published" class="chip chip-ok">{{ $t('types.published') }}</span>
                <span v-else class="chip chip-warn">{{ $t('types.unpublished') }}</span>
              </div>
            </template>
          </div>
          <TypeRawData v-if="type" :type="type" />
        </div>
      </header>

      <div class="panel-body">
        <TypeAttributes :type="type" />
      </div>
    </section>
  </template>
</template>

<style scoped>
.type-panel-head {
  padding: var(--s6) var(--s7);
}

.type-paths {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
}
</style>
