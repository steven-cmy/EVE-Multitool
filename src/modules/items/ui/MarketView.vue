<template>
  <ItemBrowserLayout mode="market" :market-group-id="Number(marketgroupid) || undefined">
    <n-result v-if="error" status="error" :title="$t('types.loadFailed')" :description="error" />
    <n-result
      v-else-if="notFound"
      status="404"
      :title="$t('types.notFound.title')"
      :description="$t('types.notFound.description')"
    />

    <section v-else class="panel">
      <header class="panel-head">
        <span class="panel-kicker">{{ $t('market.kicker') }}</span>
        <h1>{{ title }}</h1>
        <span v-if="entryCount" class="spacer" />
        <span v-if="entryCount" class="panel-count">{{ $t('types.itemsCount', { count: entryCount }) }}</span>
      </header>

      <div v-if="loading" class="panel-body data-list">
        <div v-for="index in 5" :key="`skeleton-${index}`" class="data-row-skeleton">
          <n-skeleton text style="width: 30%" />
        </div>
      </div>

      <div v-else-if="children.length > 0" class="panel-body market-grid">
        <MarketGroupRow
          v-for="child in sortedChildren"
          :key="child.marketGroupID"
          :to="{ name: 'market-group', params: { marketgroupid: child.marketGroupID } }"
          compact
          :name="groupName(child)"
          :description="firstLine(child)"
          :icon-id="child.iconID"
          :icon-type-id="representatives?.byMarketGroup.get(child.marketGroupID)"
        />
      </div>

      <template v-else-if="pagedIds.length > 0">
        <div class="panel-body market-grid">
          <TypeListItems v-for="id in pagedIds" :key="id" :id="id" type="type" compact />
        </div>
        <footer class="panel-foot market-pager">
          <n-pagination
            :item-count="typeIds.length"
            :page-sizes="[10, 25, 50, 100]"
            show-quick-jumper
            show-size-picker
            :page="page"
            :page-size="pageSize"
            @update:page="goToPage"
            @update:page-size="pageSize = $event"
          />
        </footer>
      </template>

      <div v-else class="panel-body">
        <div class="empty-note">{{ $t('types.empty') }}</div>
      </div>
    </section>
  </ItemBrowserLayout>
</template>

<script setup lang="ts">
import ItemBrowserLayout from '@/modules/items/ui/browse/ItemBrowserLayout.vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import MarketGroupRow from '@/modules/items/ui/MarketGroupRow.vue';
import {
  getMarketGroup,
  getMarketGroupPath,
  getRepresentativeTypes,
  getType,
  listMarketGroupChildren,
  pickLocale,
  type RepresentativeTypes,
  type SdeMarketGroup,
  type SdeType,
} from '@/core/sde';
import { getMarketGroupTypeIds } from '@/core/capabilities/prices';
import TypeListItems from '@/modules/items/ui/TypeListItems.vue';
import { useLanguageStore } from '@/core/settings/LanguageStore';

const props = defineProps({
  marketgroupid: {
    type: String,
    required: false,
  },
});

const i18n = useI18n();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const loading = ref(true);
const error = ref<string>();
const notFound = ref(false);
const group = ref<SdeMarketGroup>();
const parents = ref<SdeMarketGroup[]>([]);
const children = ref<SdeMarketGroup[]>([]);
const typeIds = ref<number[]>([]);
const representatives = ref<RepresentativeTypes>();
const page = ref(1);
const pageSize = ref(25);

const groupId = computed(() => (props.marketgroupid ? Number(props.marketgroupid) : undefined));

const groupName = (entry: SdeMarketGroup) => pickLocale(entry.name, lang.value);

const firstLine = (entry: SdeMarketGroup): string => {
  const description = pickLocale(entry.description, lang.value) ?? '';
  return description.split('\n')[0] ?? '';
};

const sortedChildren = computed(() =>
  [...children.value].sort((a, b) => groupName(a).localeCompare(groupName(b))),
);

const title = computed(() => (group.value ? groupName(group.value) : i18n.t('market.title')));

const entryCount = computed(() => children.value.length || typeIds.value.length);

const pagedIds = computed(() =>
  typeIds.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value),
);

// 分页条吸在视口底部，翻页后回到顶部，从新一页的第一条看起
const goToPage = (next: number) => {
  page.value = next;
  window.scrollTo({ top: 0 });
};

const load = async () => {
  loading.value = true;
  error.value = undefined;
  notFound.value = false;
  children.value = [];
  typeIds.value = [];
  parents.value = [];
  group.value = undefined;
  page.value = 1;

  try {
    const id = groupId.value;

    if (id === undefined) {
      children.value = await listMarketGroupChildren(null);
      return;
    }

    if (!Number.isFinite(id)) {
      notFound.value = true;
      return;
    }

    const entry = await getMarketGroup(id);
    if (!entry) {
      notFound.value = true;
      return;
    }

    group.value = entry;
    parents.value = await getMarketGroupPath(id);

    if (entry.hasTypes) {
      const ids = await getMarketGroupTypeIds(id);
      const types = await Promise.all(ids.map((typeId) => getType(typeId)));
      typeIds.value = types
        .filter((type): type is SdeType => Boolean(type) && type!.published === true)
        .map((type) => type.typeID);
    } else {
      children.value = await listMarketGroupChildren(id);
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
};

watch(groupId, load, { immediate: true });

// 图标是锦上添花：索引加载失败时保持通用图标，不影响列表
getRepresentativeTypes()
  .then((value) => (representatives.value = value))
  .catch(() => undefined);
</script>

<style scoped>
.spacer {
  flex: 1;
}

.panel-count {
  color: var(--muted);
  font-size: var(--t-sm);
  font-variant-numeric: tabular-nums;
}

/* 紧凑多列：像游戏内市场那样一屏看到更多条目，窄屏自动退成单列 */
.market-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
  gap: 1px var(--s4);
  padding: var(--s3);
  min-width: 0;
}

/* 列表跟随页面滚动（只有一条滚动条），矮视口下分页条保持可见 */
.market-pager {
  position: sticky;
  bottom: 0;
  z-index: 1;
  background: var(--panel);
  border-radius: 0 0 var(--radius) var(--radius);
}

.market-path {
  flex-wrap: wrap;
}

.market-path a {
  color: var(--muted);
  text-decoration: none;
}

.market-path a:hover {
  color: var(--accent);
}

.market-group-row {
  display: flex;
  align-items: flex-start;
  gap: var(--s4);
  padding: var(--s4) var(--s5);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--panel-inset);
  color: inherit;
  text-decoration: none;
  min-width: 0;
}

.market-group-row:hover {
  border-color: var(--accent-dim);
}

.market-group-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  color: var(--muted);
}

.market-group-text {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  min-width: 0;
}

.market-group-name {
  color: var(--text);
  font-weight: 600;
}

.market-group-desc {
  color: var(--muted);
  font-size: var(--t-sm);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
