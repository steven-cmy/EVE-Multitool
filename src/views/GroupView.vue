<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { getGroup, listTypeIdsByGroup, pickLocale, type SdeGroup } from '@/api/sde';
import { useLanguageStore } from '@/stores/LanguageStore';
import CategoryGroup from '@/components/Type/CategoryGroup.vue';
import TypeListItems from '@/components/Type/TypeListItems.vue';

const props = defineProps({
  groupid: {
    type: String,
    required: true,
  },
});

const i18n = useI18n();
const route = useRoute();
const router = useRouter();
const langStore = useLanguageStore();

const loading = ref(true);
const error = ref<string>();
const notFound = ref(false);
const group = ref<SdeGroup>();
const typeIds = ref<number[]>([]);
const page = ref<number>(route.query.page ? parseInt(route.query.page as string) : 1);
const pageSize = ref<number>(
  route.query.page_size ? parseInt(route.query.page_size as string) : 10,
);
const showUnpublished = ref(route.query.unpublished === '1');

const lang = computed(() => langStore.getShortLocale() ?? 'en');
const title = computed(() =>
  group.value ? pickLocale(group.value.name, lang.value) : i18n.t('types.category'),
);
const pagedIds = computed(() =>
  typeIds.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value),
);

const load = async () => {
  loading.value = true;
  error.value = undefined;
  notFound.value = false;
  try {
    const id = Number(props.groupid);
    const entry = await getGroup(id);
    if (!entry) {
      notFound.value = true;
      group.value = undefined;
      typeIds.value = [];
      return;
    }
    group.value = entry;
    typeIds.value = await listTypeIdsByGroup(id, showUnpublished.value);
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
};

watch(
  () => props.groupid,
  async () => {
    page.value = 1;
    await load();
  },
  { immediate: true },
);

watch(showUnpublished, async () => {
  page.value = 1;
  await load();
});

// 开关状态放进 query，链接可以分享
watch(showUnpublished, (value) => {
  const query = { ...route.query };
  if (value) {
    query.unpublished = '1';
  } else {
    delete query.unpublished;
  }
  router.replace({ query });
});
</script>

<template>
  <CategoryGroup :group_id="groupid" />
  <n-result v-if="error" status="error" :title="$t('types.loadFailed')" :description="error" />
  <n-result
    v-else-if="notFound"
    status="404"
    :title="$t('types.notFound.title')"
    :description="$t('types.notFound.description')"
  />
  <section v-else class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('types.dossier') }}</span>
      <h1>{{ title }}</h1>
      <span v-if="!loading" class="panel-sub">{{ $t('types.itemsCount', { count: typeIds.length }) }}</span>
      <span class="spacer"></span>
      <span class="kicker">{{ $t('types.showUnpublished') }}</span>
      <n-switch v-model:value="showUnpublished" size="small" />
    </header>

    <div v-if="loading" class="data-list">
      <div v-for="index in 5" :key="`skeleton-${index}`" class="data-row-skeleton">
        <n-skeleton text style="width: 30%" />
      </div>
    </div>
    <div v-else-if="pagedIds.length === 0" class="empty-note">{{ $t('types.empty') }}</div>
    <div v-else class="data-list">
      <TypeListItems v-for="id in pagedIds" :key="id" :id="id" type="type" />
    </div>

    <footer class="panel-foot">
      <n-pagination
        :item-count="typeIds.length"
        :page-sizes="[10, 25, 50, 100]"
        show-quick-jumper
        show-size-picker
        @update:page="page = $event"
        @update:page-size="pageSize = $event"
        :page="page"
        :page-size="pageSize"
      />
    </footer>
  </section>
</template>

<style scoped>
.spacer {
  flex: 1;
}
</style>
