<script setup lang="ts">
import ItemBrowserLayout from '@/components/Browse/ItemBrowserLayout.vue';
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import {
  getCategory,
  getRepresentativeTypes,
  listCategories,
  listGroupsByCategory,
  pickLocale,
  type RepresentativeTypes,
  type SdeCategory,
  type SdeGroup,
  type SdeSearchRow,
} from '@/api/sde';
import { useLanguageStore } from '@/stores/LanguageStore';
import TypePicker from '@/components/Type/TypePicker.vue';
import MarketGroupRow from '@/components/Market/MarketGroupRow.vue';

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
const representatives = ref<RepresentativeTypes>();
const showUnpublished = ref(route.query.unpublished === '1');

const lang = computed(() => langStore.getShortLocale() ?? 'en');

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

const openType = (row: SdeSearchRow) => {
  void router.push({ name: 'types-showinfo', params: { typeid: row[0] } });
};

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

watch(() => props.categoryid, load, { immediate: true });

// 图标是锦上添花：索引加载失败时保持通用图标，不影响列表
getRepresentativeTypes()
  .then((value) => (representatives.value = value))
  .catch(() => undefined);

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
  <ItemBrowserLayout mode="category" :category-id="Number(categoryid) || undefined">
  <n-result v-if="error" status="error" :title="$t('types.loadFailed')" :description="error" />
  <n-result
    v-else-if="notFound"
    status="404"
    :title="$t('types.notFound.title')"
    :description="$t('types.notFound.description')"
  />
  <section v-else class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('types.browse') }}</span>
      <h1>{{ title }}</h1>
      <span v-if="!loading" class="panel-sub">{{ $t('types.itemsCount', { count: ids.length }) }}</span>
      <TypePicker class="head-search" :placeholder="$t('search.placeholder')" @select="openType" />
      <span class="spacer"></span>
      <span class="kicker">{{ $t('types.showUnpublished') }}</span>
      <n-switch v-model:value="showUnpublished" size="small" />
    </header>

    <div v-if="loading" class="data-list">
      <div v-for="index in 5" :key="`skeleton-${index}`" class="data-row-skeleton">
        <n-skeleton text style="width: 30%" />
      </div>
    </div>
    <div v-else-if="ids.length === 0" class="empty-note">{{ $t('types.empty') }}</div>
    <div v-else class="data-list">
      <MarketGroupRow
        v-for="id in ids"
        :key="id"
        :to="
          categoryid
            ? { name: 'group', params: { groupid: id } }
            : { name: 'category', params: { categoryid: id } }
        "
        :name="
          categoryid
            ? pickLocale(groups.find((entry) => entry.groupID === id)?.name, lang) || String(id)
            : pickLocale(categories.find((entry) => entry.categoryID === id)?.name, lang) || String(id)
        "
        :icon-id="
          categoryid
            ? groups.find((entry) => entry.groupID === id)?.iconID
            : categories.find((entry) => entry.categoryID === id)?.iconID
        "
        :icon-type-id="
          categoryid ? representatives?.byGroup.get(id) : representatives?.byCategory.get(id)
        "
        :description="$t(categoryid ? 'types.groupId' : 'types.categoryId', { id })"
      />
    </div>
  </section>
</ItemBrowserLayout>
</template>

<style scoped>
.panel-head {
  flex-wrap: wrap;
}

.panel-head h1 {
  white-space: nowrap;
}

.head-search {
  width: 260px;
  flex: 0 1 260px;
  min-width: 160px;
}

@media (max-width: 860px) {
  .head-search {
    flex-basis: 100%;
    width: 100%;
  }
}

.spacer {
  flex: 1;
}
</style>
