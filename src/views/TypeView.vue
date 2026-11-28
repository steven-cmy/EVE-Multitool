<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { getType, pickLocale, type SdeType } from '@/api/sde';
import EVEMarkup from '@/components/EVEMarkup.vue';
import MarketGroups from '@/components/Type/MarketGroups.vue';
import CategoryGroup from '@/components/Type/CategoryGroup.vue';
import TypeImage from '@/components/Type/TypeImage.vue';
import TypeAttributes from '@/components/Type/TypeAttributes.vue';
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
const description = computed(() =>
  type.value ? pickLocale(type.value.description, lang.value) : '',
);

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
    <CategoryGroup :type="type" />
    <MarketGroups :type="type" />
    <main>
      <n-card embedded style="margin-top: 2vh">
        <n-thing>
          <template #avatar>
            <n-skeleton v-if="loading || !type" height="64px" width="64px" />
            <TypeImage v-else :typeid="type.typeID" />
          </template>
          <template #header>
            <n-skeleton v-if="loading" text style="width: 20%" />
            <n-h1 v-else>{{ name }}</n-h1>
          </template>
          <template #header-extra>
            {{ type?.typeID }}
          </template>
          <template #description>
            <n-text>
              <EVEMarkup :html="description" />
            </n-text>
          </template>
          <TypeAttributes :type="type" />
        </n-thing>
      </n-card>
    </main>
  </template>
</template>
