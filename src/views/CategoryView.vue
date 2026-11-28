<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import {
  getCategory,
  listCategories,
  listGroupsByCategory,
  pickLocale,
  type SdeCategory,
  type SdeGroup,
} from '@/api/sde';
import { useLanguageStore } from '@/stores/LanguageStore';
import CategoryGroup from '@/components/Type/CategoryGroup.vue';
import TypeListItems from '@/components/Type/TypeListItems.vue';

const props = defineProps({
  categoryid: {
    type: String,
  },
});

const i18n = useI18n();
const route = useRoute();
const router = useRouter();
const langStore = useLanguageStore();

const loading = ref(true);
const error = ref<string>();
const notFound = ref(false);
const category = ref<SdeCategory>();
const categories = ref<SdeCategory[]>([]);
const groups = ref<SdeGroup[]>([]);
const page = ref<number>(route.query.page ? parseInt(route.query.page as string) : 1);
const pageSize = ref<number>(
  route.query.page_size ? parseInt(route.query.page_size as string) : 10,
);
const showUnpublished = ref(route.query.unpublished === '1');

const lang = computed(() => langStore.getShortLocale() ?? 'en');
const listingType = computed(() => (props.categoryid ? 'group' : 'category'));

const title = computed(() =>
  category.value ? pickLocale(category.value.name, lang.value) : i18n.t('types.category'),
);

// 关闭「显示未发布」时只保留 published === true 的条目
const ids = computed<number[]>(() => {
  if (props.categoryid) {
    return groups.value
      .filter((group) => showUnpublished.value || group.published)
      .map((group) => group.groupID);
  }
  return categories.value
    .filter((entry) => showUnpublished.value || entry.published)
    .map((entry) => entry.categoryID);
});

const pagedIds = computed(() =>
  ids.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value),
);

const load = async () => {
  loading.value = true;
  error.value = undefined;
  notFound.value = false;
  try {
    if (props.categoryid) {
      const id = Number(props.categoryid);
      const [entry, groupList] = await Promise.all([getCategory(id), listGroupsByCategory(id)]);
      if (!entry) {
        notFound.value = true;
        category.value = undefined;
        groups.value = [];
        return;
      }
      category.value = entry;
      groups.value = groupList;
    } else {
      categories.value = await listCategories();
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
};

watch(
  () => props.categoryid,
  async () => {
    page.value = 1;
    await load();
  },
  { immediate: true },
);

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
  <CategoryGroup :category_id="categoryid" />
  <n-result v-if="error" status="error" :title="$t('types.loadFailed')" :description="error" />
  <n-result
    v-else-if="notFound"
    status="404"
    :title="$t('types.notFound.title')"
    :description="$t('types.notFound.description')"
  />
  <main v-else>
    <n-list hoverable>
      <template #header>
        <n-flex justify="space-between" align="center">
          <n-h1 style="margin: 0">
            <n-skeleton v-if="loading" text style="width: 10%" />
            <template v-else>{{ title }}</template>
          </n-h1>
          <n-flex align="center" :size="8" style="white-space: nowrap">
            <n-text depth="3">{{ $t('types.showUnpublished') }}</n-text>
            <n-switch v-model:value="showUnpublished" />
          </n-flex>
        </n-flex>
      </template>
      <template #footer>
        <n-pagination
          :item-count="ids.length"
          :page-sizes="[10, 25, 50, 100]"
          show-quick-jumper
          show-size-picker
          @update:page="page = $event"
          @update:page-size="pageSize = $event"
          :page="page"
          :page-size="pageSize"
        />
      </template>
      <template v-if="loading">
        <n-list-item v-for="index in 5" :key="`skeleton-${index}`">
          <n-thing>
            <template #header>
              <n-skeleton text style="width: 30%" />
            </template>
          </n-thing>
        </n-list-item>
      </template>
      <template v-else>
        <TypeListItems v-for="id in pagedIds" :key="id" :id="id" :type="listingType" />
      </template>
    </n-list>
  </main>
</template>
