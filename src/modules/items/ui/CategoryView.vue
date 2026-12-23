<script setup lang="ts">
import ItemBrowserLayout from '@/modules/items/ui/browse/ItemBrowserLayout.vue';
import BrowserPath from '@/modules/items/ui/browse/BrowserPath.vue';
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import {
  getCategory,
  getRepresentativeTypes,
  listAllGroups,
  listCategories,
  listGroupsByCategory,
  pickLocale,
  type RepresentativeTypes,
  type SdeCategory,
  type SdeGroup,
} from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import type { GroupEntry } from '@/modules/items/ui/market/MarketGroupItem.vue';
import { crumbIconUrl } from '@/shared/type/iconUrl';
import BrowserList from '@/modules/items/ui/browse/BrowserList.vue';
import MarketGroupItem from '@/modules/items/ui/market/MarketGroupItem.vue';

const props = defineProps({
  categoryid: {
    type: String,
  },
});

const i18n = useI18n();
const route = useRoute();
const router = useRouter();
const langStore = useLanguageStore();

const categoryid = computed(() => props.categoryid);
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

/** 已发布且下面有已发布物品的组（代表物品索引没加载好时先不判断后者） */
const hasItems = (group: SdeGroup): boolean =>
  group.published && (representatives.value?.byGroup.has(group.groupID) ?? true);

// 关闭「显示未发布」时只保留有东西可看的条目
const ids = computed<number[]>(() => {
  if (props.categoryid) {
    return groups.value
      .filter((group) => showUnpublished.value || hasItems(group))
      .map((group) => group.groupID);
  }
  const filled = new Set(groups.value.filter(hasItems).map((group) => group.categoryID));
  return categories.value
    .filter((entry) => showUnpublished.value || (entry.published && filled.has(entry.categoryID)))
    .map((entry) => entry.categoryID);
});

const entryOf = (id: number): GroupEntry =>
  categoryid.value
    ? {
        to: { name: 'group', params: { groupid: id } },
        name: pickLocale(groups.value.find((entry) => entry.groupID === id)?.name, lang.value) || String(id),
        description: i18n.t('types.groupId', { id }),
        iconId: groups.value.find((entry) => entry.groupID === id)?.iconID,
        iconTypeId: representatives.value?.byGroup.get(id),
      }
    : {
        to: { name: 'category', params: { categoryid: id } },
        name:
          pickLocale(categories.value.find((entry) => entry.categoryID === id)?.name, lang.value) ||
          String(id),
        description: i18n.t('types.categoryId', { id }),
        iconId: categories.value.find((entry) => entry.categoryID === id)?.iconID,
        iconTypeId: representatives.value?.byCategory.get(id),
      };

const iconOf = (id: number) => {
  const entry = entryOf(id);
  return crumbIconUrl(entry.iconId, entry.iconTypeId, 48);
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
      [categories.value, groups.value] = await Promise.all([listCategories(), listAllGroups()]);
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
  <ItemBrowserLayout v-slot="{ crumbs }" mode="category" :category-id="Number(categoryid) || undefined">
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
        <span v-if="!loading" class="panel-sub">{{
          $t('types.itemsCount', { count: ids.length })
        }}</span>
        <span class="spacer"></span>
        <span class="kicker">{{ $t('types.showUnpublished') }}</span>
        <n-switch v-model:value="showUnpublished" size="small" />
      </header>
      <BrowserPath :crumbs="crumbs" />

      <div v-if="loading" class="data-list">
        <div v-for="index in 5" :key="`skeleton-${index}`" class="data-row-skeleton">
          <n-skeleton text style="width: 30%" />
        </div>
      </div>
      <div v-else-if="ids.length === 0" class="empty-note">{{ $t('types.empty') }}</div>
      <BrowserList v-else :ids="ids" :icon-url="iconOf">
        <template #default="{ id }"><MarketGroupItem :group="entryOf(id)" /></template>
      </BrowserList>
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

.spacer {
  flex: 1;
}
</style>
