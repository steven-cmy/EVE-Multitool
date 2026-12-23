<template>
  <div class="browse-tree">
    <div class="tree-search">
      <TypePicker class="tree-picker" :placeholder="i18n.t('search.placeholder')" @select="openType" />
      <button
        type="button"
        class="tree-collapse"
        :title="i18n.t('browse.collapseAll')"
        :aria-label="i18n.t('browse.collapseAll')"
        @click="store.collapseAll()"
      >
        <n-icon size="16"><FoldUp /></n-icon>
      </button>
      <n-popover trigger="click" placement="bottom-end">
        <template #trigger>
          <button
            type="button"
            class="tree-collapse"
            :title="i18n.t('browse.settings')"
            :aria-label="i18n.t('browse.settings')"
          >
            <n-icon size="16"><Settings /></n-icon>
          </button>
        </template>
        <div class="tree-settings">
          <label class="tree-setting">
            <span>{{ i18n.t('browse.byCategory') }}</span>
            <n-switch
              :value="store.mode === 'category'"
              size="small"
              @update:value="store.chooseMode($event ? 'category' : 'market')"
            />
          </label>
          <DefaultLocationSetting />
          <n-button size="small" secondary @click="refreshOrders">
            <template #icon><n-icon><Refresh /></n-icon></template>
            {{ i18n.t('market.orderList.refresh') }}
          </n-button>
          <div class="tree-order-settings">
            <span class="tree-setting-title">{{ i18n.t('market.orderList.settings.title') }}</span>
            <OrderSettingsPanel />
          </div>
          <label v-if="store.mode === 'category'" class="tree-setting">
            <span>{{ i18n.t('types.showUnpublished') }}</span>
            <n-switch v-model:value="store.showUnpublished" size="small" />
          </label>
        </div>
      </n-popover>
    </div>
    <div class="tree-modes" role="tablist">
      <button
        v-for="item in tabs"
        :key="item.value"
        type="button"
        role="tab"
        class="tree-mode"
        :class="{ active: store.panel === item.value }"
        :aria-selected="store.panel === item.value"
        @click="store.panel = item.value"
      >
        {{ item.label }}
      </button>
    </div>

    <QuickbarPanel v-if="store.panel === 'quickbar'" />
    <div v-else-if="loading" class="tree-skeleton">
      <n-skeleton v-for="index in 8" :key="index" text style="width: 70%" />
    </div>
    <p v-else-if="failed" class="tree-note">{{ i18n.t('types.loadFailed') }}</p>
    <ul v-else ref="listEl" class="tree-list" role="tree">
      <li
        v-for="row in rows"
        :key="row.node.key"
        class="tree-row"
        :class="{ selected: row.node.key === selectedKey }"
        :style="{ paddingLeft: `${row.depth * 14 + 4}px` }"
        role="treeitem"
        :aria-expanded="row.node.children.length ? row.expanded : undefined"
        :aria-selected="row.node.key === selectedKey"
        @mouseenter="prefetchChildren(row.node)"
      >
        <button
          v-if="row.node.children.length"
          type="button"
          class="tree-caret"
          :aria-label="row.expanded ? i18n.t('browse.collapse') : i18n.t('browse.expand')"
          @click="onToggle(row.node)"
        >
          <n-icon size="14"><ChevronDown v-if="row.expanded" /><ChevronRight v-else /></n-icon>
        </button>
        <span v-else class="tree-caret tree-caret-empty" aria-hidden="true" />
        <RouterLink v-slot="{ href, navigate }" :to="row.node.to" custom>
          <a
            :href="href"
            class="tree-link"
            :title="row.node.name"
            @click="onRowClick($event, row.node, navigate)"
          >
            <CrumbIcon :icon-id="row.node.iconId" :icon-type-id="row.node.iconTypeId" />
            <span class="tree-name">{{ row.node.name }}</span>
          </a>
        </RouterLink>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { PathCrumb, TreeNode } from './tree';
import { useI18n } from 'vue-i18n';
import { ChevronDown, ChevronRight, FoldUp, Refresh, Settings } from '@vicons/tabler';
import { OrderSettingsPanel } from '@/modules/market';
import { refreshOrders } from '@/shared/market/orderRefresh';
import DefaultLocationSetting from '@/shared/market/DefaultLocationSetting.vue';
import QuickbarPanel from '@/modules/items/ui/quickbar/QuickbarPanel.vue';
import {
  getMarketGroupMap,
  getRepresentativeTypes,
  listAllGroups,
  listCategories,
  pickLocale,
  type RepresentativeTypes,
  type SdeCategory,
  type SdeGroup,
  type SdeSearchRow,
  type SdeMarketGroup,
} from '@/core/sde';
import { prefetchImages } from '@/core/images';
import { crumbIconUrl } from '@/shared/type/iconUrl';
import { useBrowseStore } from '@/modules/items/store/BrowseStore';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import TypePicker from '@/shared/type/TypePicker.vue';
import CrumbIcon from '@/shared/type/CrumbIcon.vue';
import {
  buildCategoryTree,
  buildMarketTree,
  flattenTree,
  marketAncestorKeys,
} from './tree';

/** 左侧树：市场分组 / 分类·物品组两种模式。数据全部来自已加载的 SDE 小表，不产生额外请求 */
const props = defineProps<{ selectedKey?: string }>();
const emit = defineEmits<{ path: [crumbs: PathCrumb[]] }>();

const i18n = useI18n();
const router = useRouter();

/** 搜索结果：打开物品页，外壳按物品所在分组定位树 */
const openType = (row: SdeSearchRow) => {
  void router.push({ name: 'types-showinfo', params: { typeid: row[0] } });
};
const store = useBrowseStore();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const listEl = ref<HTMLElement>();
const loading = ref(true);
const failed = ref(false);
const marketGroups = ref<Map<number, SdeMarketGroup>>(new Map());
const categories = ref<SdeCategory[]>([]);
const groups = ref<SdeGroup[]>([]);
const icons = ref<RepresentativeTypes>();

const tabs = computed(() => [
  { value: 'browse' as const, label: i18n.t('browse.tabBrowse') },
  { value: 'quickbar' as const, label: i18n.t('browse.tabQuickbar') },
]);

const load = async () => {
  try {
    [marketGroups.value, categories.value, groups.value] = await Promise.all([
      getMarketGroupMap(),
      listCategories(),
      listAllGroups(),
    ]);
  } catch (error) {
    console.error('browse tree load failed:', error);
    failed.value = true;
  } finally {
    loading.value = false;
  }
  // 图标是锦上添花：失败时保持通用图标
  getRepresentativeTypes()
    .then((value) => (icons.value = value))
    .catch(() => undefined);
};
void load();

const roots = computed(() =>
  store.mode === 'market'
    ? buildMarketTree(marketGroups.value.values(), lang.value, icons.value)
    : buildCategoryTree(categories.value, groups.value, lang.value, store.showUnpublished, icons.value),
);

const rows = computed(() => flattenTree(roots.value, store.expanded));

const selectedKey = computed(() => props.selectedKey);

/** 选中项的祖先全部展开，并把选中行滚到可见位置 */
const reveal = async () => {
  const key = selectedKey.value;
  if (!key || loading.value) return;
  if (key.startsWith('mg:')) {
    store.expandAll(marketAncestorKeys(Number(key.slice(3)), marketGroups.value).slice(1));
  } else if (key.startsWith('grp:')) {
    const group = groups.value.find((entry) => entry.groupID === Number(key.slice(4)));
    if (group && !group.published) store.showUnpublished = true;
    if (group) store.expandAll([`cat:${group.categoryID}`]);
  }
  await nextTick();
  // 只滚动树自己的容器，不带动整页
  const list = listEl.value;
  const row = list?.querySelector<HTMLElement>('.tree-row.selected');
  if (list && row) {
    const top = row.offsetTop;
    if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = top - list.clientHeight / 3;
    }
  }
};

watch([selectedKey, loading, () => store.mode], reveal, { immediate: true });

/** 当前选中项的路径（市场分组链 / 分类 › 物品组），每一级都带跳转目标，给外壳显示 */
const pathCrumbs = computed<PathCrumb[]>(() => {
  const key = selectedKey.value;
  if (!key || loading.value) return [];
  const crumbs: PathCrumb[] = [];
  const addCategory = (id: number | undefined) => {
    const category = categories.value.find((entry) => entry.categoryID === id);
    if (category) {
      crumbs.push({
        name: pickLocale(category.name, lang.value),
        to: { name: 'category', params: { categoryid: category.categoryID } },
      });
    }
  };
  if (key.startsWith('mg:')) {
    for (const k of marketAncestorKeys(Number(key.slice(3)), marketGroups.value).reverse()) {
      const id = Number(k.slice(3));
      crumbs.push({
        name: pickLocale(marketGroups.value.get(id)?.name, lang.value),
        to: { name: 'market-group', params: { marketgroupid: id } },
      });
    }
  } else if (key.startsWith('grp:')) {
    const group = groups.value.find((entry) => entry.groupID === Number(key.slice(4)));
    addCategory(group?.categoryID);
    if (group) {
      crumbs.push({
        name: pickLocale(group.name, lang.value),
        to: { name: 'group', params: { groupid: group.groupID } },
      });
    }
  } else if (key.startsWith('cat:')) {
    addCategory(Number(key.slice(4)));
  }
  return crumbs.filter((crumb) => crumb.name);
});
watch(pathCrumbs, (crumbs) => emit('path', crumbs), { immediate: true });

/** 悬停或展开时提前加载子节点的图标，展开时就不会逐个出现 */
const prefetchChildren = (node: TreeNode) => {
  if (node.children.length === 0) return;
  prefetchImages(node.children.map((child) => crumbIconUrl(child.iconId, child.iconTypeId)));
};

const onToggle = (node: TreeNode) => {
  prefetchChildren(node);
  store.toggle(node.key);
};

/**
 * 和游戏里一样：有下级的项点一下只展开 / 收起，不改变右侧当前分组；最末级的分组才是选中。
 * Ctrl / 中键等仍按链接处理（新标签页打开该分组）。
 */
const onRowClick = (event: MouseEvent, node: TreeNode, navigate: (event: MouseEvent) => unknown) => {
  if (node.children.length === 0) {
    void navigate(event);
    return;
  }
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  onToggle(node);
};
</script>

<style scoped>
.browse-tree {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.tree-search {
  display: flex;
  align-items: center;
  gap: var(--s2);
  padding: var(--s3);
  border-bottom: 1px solid var(--line-soft);
}

.tree-picker {
  flex: 1;
  min-width: 0;
}

.tree-collapse {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid var(--line-soft);
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}

.tree-collapse:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.tree-settings {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}

.tree-setting-title {
  color: var(--muted);
  font-size: var(--t-xs);
}

.tree-order-settings {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  max-width: 320px;
  max-height: 50vh;
  overflow-y: auto;
}

.tree-setting {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s5);
  white-space: nowrap;
}

.tree-unpublished {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  padding: var(--s2) var(--s3);
  border-bottom: 1px solid var(--line-soft);
  color: var(--muted);
  font-size: 0.85em;
}

.tree-modes {
  display: flex;
  border-bottom: 1px solid var(--line-soft);
}

.tree-mode {
  flex: 1;
  padding: var(--s3) var(--s2);
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--muted);
  font: inherit;
  cursor: pointer;
}

.tree-mode:hover {
  color: var(--text);
}

.tree-mode.active {
  color: var(--accent);
  border-bottom-color: var(--accent);
}

.tree-list {
  position: relative;
  margin: 0;
  padding: var(--s2) 0;
  list-style: none;
  overflow-y: auto;
  overscroll-behavior: contain;
  flex: 1;
  min-height: 0;
}

.tree-row {
  display: flex;
  align-items: center;
  min-width: 0;
}

.tree-row.selected {
  background: var(--accent-soft, rgba(120, 180, 220, 0.12));
}

.tree-caret {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 22px;
  height: 24px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}

.tree-caret-empty {
  cursor: default;
}

.tree-link {
  display: flex;
  align-items: center;
  gap: var(--s2);
  flex: 1;
  min-width: 0;
  padding: 2px var(--s2) 2px 0;
  color: var(--text);
  text-decoration: none;
}

.tree-link:hover {
  color: var(--accent);
}

.tree-row.selected .tree-link {
  color: var(--accent);
}

.tree-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-skeleton,
.tree-note {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s4);
  color: var(--muted);
}
</style>
