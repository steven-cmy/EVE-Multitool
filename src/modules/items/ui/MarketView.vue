<template>
  <ItemBrowserLayout
    mode="market"
    :market-group-id="layoutGroupId"
    :group-id="selectedType?.groupID"
    :category-id="selectedCategoryId"
  >
    <n-result v-if="error" status="error" :title="$t('types.loadFailed')" :description="error" />
    <n-result
      v-else-if="notFound"
      status="404"
      :title="$t('types.notFound.title')"
      :description="$t('types.notFound.description')"
    />

    <section v-else class="panel market-panel">
      <header class="panel-head">
        <span class="panel-kicker">{{ $t('market.kicker') }}</span>
        <h1>{{ title }}</h1>
        <span v-if="tab === 'groups' && entryCount" class="panel-count">
          {{ $t('types.itemsCount', { count: entryCount }) }}
        </span>
        <span class="spacer" />
        <SystemSelect
          :model-value="market.systemId"
          class="panel-location"
          @update:model-value="market.setSystem"
        />
      </header>

      <n-tabs v-model:value="tab" type="line" class="market-tabs" :animated="false">
        <n-tab-pane name="details" :tab="$t('marketBrowser.tabDetails')" display-directive="show:lazy">
          <div class="market-scroll">
            <template v-if="selectedType">
              <div class="details-head">
                <span class="details-icon"><TypeImage :typeid="selectedType.typeID" /></span>
                <h2>{{ pickLocale(selectedType.name, lang) }}</h2>
                <div class="details-tools">
                  <n-tooltip trigger="hover">
                    <template #trigger>
                      <span
                        class="details-published"
                        :class="selectedType.published ? 'is-published' : 'is-unpublished'"
                        role="img"
                        tabindex="0"
                        :aria-label="publishedText"
                      >
                        <n-icon size="18"><Eye v-if="selectedType.published" /><EyeOff v-else /></n-icon>
                      </span>
                    </template>
                    {{ publishedText }}
                  </n-tooltip>
                  <n-button v-if="isShip" size="small" tag="a" :href="fittingLink" target="_blank" rel="noopener">
                    {{ $t('types.openInFitting') }}
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="quickbar.has(selectedType.typeID)"
                    @click="quickbar.add(selectedType.typeID)"
                  >
                    {{ quickbar.has(selectedType.typeID) ? $t('quickbar.inBar') : $t('quickbar.add') }}
                  </n-button>
                  <TypeRawData :type="selectedType" />
                </div>
              </div>
              <!-- 和物品页同一套标签：描述、属性、技能、工业、被使用…以及市场（订单、行情分析） -->
              <TypeAttributes
                :key="`${selectedType.typeID}-${detailNonce}`"
                :type="selectedType"
                :initial-tab="detailTab"
              >
                <template #extra>
                  <n-tab-pane
                    v-for="extra in extraTabs"
                    :key="`${selectedType.typeID}-${extra.key}`"
                    :name="extra.key"
                    :tab="$t(extra.labelKey)"
                  >
                    <component :is="componentOf(extra)" :type="selectedType" />
                  </n-tab-pane>
                </template>
              </TypeAttributes>
            </template>
            <div v-else class="empty-note">
              <strong>{{ $t('marketBrowser.noType') }}</strong>
              <span>{{ $t('marketBrowser.noTypeHint') }}</span>
            </div>
          </div>
        </n-tab-pane>

        <n-tab-pane name="groups" :tab="$t('marketBrowser.tabGroups')" display-directive="show:lazy">
          <div class="market-scroll">
            <div v-if="loading" class="data-list">
              <div v-for="index in 5" :key="`skeleton-${index}`" class="data-row-skeleton">
                <n-skeleton text style="width: 30%" />
              </div>
            </div>

            <template v-else-if="children.length > 0">
              <LazyRow v-for="child in sortedChildren" :key="child.marketGroupID">
                <MarketGroupItem
                  :group="{
                    to: { name: 'market-group', params: { marketgroupid: child.marketGroupID } },
                    name: groupName(child),
                    description: fullText(child),
                    iconId: child.iconID,
                    iconTypeId: representatives?.byMarketGroup.get(child.marketGroupID),
                  }"
                />
              </LazyRow>
            </template>

            <template v-else-if="typeIds.length > 0">
              <LazyRow v-for="id in typeIds" :key="id">
                <MarketGroupItem :type-id="id" @select="selectType" />
              </LazyRow>
            </template>

            <div v-else class="empty-note">{{ $t('types.empty') }}</div>
          </div>
        </n-tab-pane>
      </n-tabs>
    </section>
    <MarketTicker />
  </ItemBrowserLayout>
</template>

<script setup lang="ts">
import ItemBrowserLayout from '@/modules/items/ui/browse/ItemBrowserLayout.vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  getGroup,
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
import LazyRow from '@/modules/items/ui/LazyRow.vue';
import MarketGroupItem from '@/modules/items/ui/market/MarketGroupItem.vue';
import MarketTicker from '@/modules/items/ui/market/MarketTicker.vue';
import TypeAttributes from '@/modules/items/ui/TypeAttributes.vue';
import { useTypeTabs } from '@/modules/items/ui/tabs/useTypeTabs';
import TypeImage from '@/shared/type/TypeImage.vue';
import { prefetchImages } from '@/core/images';
import { typeIconUrl } from '@/shared/type/iconUrl';
import { useRoute, useRouter } from 'vue-router';
import { Eye, EyeOff } from '@vicons/tabler';
import SystemSelect from '@/shared/market/SystemSelect.vue';
import { useMarketStore } from '@/shared/market/MarketStore';
import { applyDefaultLocation } from '@/shared/market/defaultLocation';
import { useQuickbarStore } from '@/modules/items/store/QuickbarStore';
import TypeRawData from '@/modules/items/ui/TypeRawData.vue';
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
const quickbar = useQuickbarStore();
const market = useMarketStore();
void applyDefaultLocation();
const route = useRoute();
const router = useRouter();

/** 右侧两个标签：详情（所选物品的订单）/ 分组（当前分组下的物品，不分页，溢出滚动） */
const tab = ref<'details' | 'groups'>('details');
const selectedType = ref<SdeType>();
const { tabs: extraTabs, componentOf } = useTypeTabs(selectedType);

/** 左侧树定位：有分组按分组，没有就按所选物品自己的市场分组 */
const layoutGroupId = computed(
  () => (Number(props.marketgroupid) || undefined) ?? selectedType.value?.marketGroupID,
);
const publishedText = computed(() =>
  selectedType.value?.published ? i18n.t('types.published') : i18n.t('types.unpublished'),
);
const isShip = ref(false);
const selectedCategoryId = ref<number>();
const fittingLink = computed(() =>
  selectedType.value
    ? router.resolve({ name: 'fitting', query: { ship: String(selectedType.value.typeID) } }).href
    : '',
);
const selectedId = computed(() => {
  const raw = Number(route.query.type);
  return Number.isFinite(raw) && raw > 0 ? raw : undefined;
});

/** 详情里先打开哪个标签：描述 / 对比 / 市场；nonce 让同一个物品再点按钮也能重新定位 */
const detailTab = ref(typeof route.query.tab === 'string' ? route.query.tab : 'description');
const detailNonce = ref(0);

const selectType = (id: number, target = 'description') => {
  detailTab.value = target;
  detailNonce.value += 1;
  void router.push({ query: { ...route.query, type: String(id), tab: target } });
};

watch(
  selectedId,
  async (id) => {
    selectedType.value = id ? await getType(id) : undefined;
    const typeGroup = selectedType.value
      ? await getGroup(selectedType.value.groupID).catch(() => undefined)
      : undefined;
    selectedCategoryId.value = typeGroup?.categoryID;
    isShip.value = typeGroup?.categoryID === 6;
    // 详情和分组各是一条历史：选中物品 → 详情；返回到没有物品的那条 → 回到分组（没有分组就停在详情）
    if (id) tab.value = 'details';
    else if (props.marketgroupid !== undefined) tab.value = 'groups';
  },
  { immediate: true },
);

// 前进 / 后退时，详情里的标签（描述 / 对比 / 市场）跟着地址走
watch(
  () => route.query.tab,
  (next) => {
    if (typeof next === 'string' && next !== detailTab.value) {
      detailTab.value = next;
      detailNonce.value += 1;
    }
  },
);

const groupId = computed(() => (props.marketgroupid ? Number(props.marketgroupid) : undefined));

// 分组里的物品：列表是按滚动位置懒渲染的，这里先把前几十个图标预热
watch(typeIds, (ids) => prefetchImages(ids.slice(0, 48).map(typeIconUrl)));

const groupName = (entry: SdeMarketGroup) => pickLocale(entry.name, lang.value);

const fullText = (entry: SdeMarketGroup): string => pickLocale(entry.description, lang.value) ?? '';

const sortedChildren = computed(() =>
  [...children.value].sort((a, b) => groupName(a).localeCompare(groupName(b))),
);

const title = computed(() => (group.value ? groupName(group.value) : i18n.t('market.title')));

const entryCount = computed(() => children.value.length || typeIds.value.length);

const load = async () => {
  loading.value = true;
  error.value = undefined;
  notFound.value = false;
  children.value = [];
  typeIds.value = [];
  parents.value = [];
  group.value = undefined;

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
// 进入某个分组时切到分组标签；根页面没有分组，停在详情
watch(
  groupId,
  (id) => {
    if (id !== undefined && !selectedId.value) tab.value = 'groups';
  },
  { immediate: true },
);

// 图标是锦上添花：索引加载失败时保持通用图标，不影响列表
getRepresentativeTypes()
  .then((value) => (representatives.value = value))
  .catch(() => undefined);
</script>

<style scoped>
.spacer {
  flex: 1;
}

.panel-location {
  flex: none;
}

.panel-count {
  color: var(--muted);
  font-size: var(--t-sm);
  font-variant-numeric: tabular-nums;
}

/* 紧凑多列：像游戏内市场那样一屏看到更多条目，窄屏自动退成单列 */
.market-tabs {
  padding: 0 var(--s4);
}

/* 内容区自己滚动，不分页 */
.market-scroll {
  max-height: calc(100vh - 260px);
  min-height: 240px;
  overflow-y: auto;
}

.empty-note {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s7);
  color: var(--muted);
}

.details-head {
  display: flex;
  align-items: center;
  gap: var(--s4);
  padding: var(--s3) 0;
}

.details-head h2 {
  margin: 0;
  flex: 1;
}

.details-icon {
  flex: none;
  width: 48px;
  height: 48px;
  overflow: hidden;
}

.details-icon :deep(.n-image),
.details-icon :deep(img) {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.details-tools {
  display: flex;
  align-items: center;
  gap: var(--s2);
  flex: none;
}

.details-published {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  cursor: help;
}

.is-published {
  color: var(--ok);
}

.is-unpublished {
  color: var(--warn);
}

.market-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
  gap: 1px var(--s4);
  padding: var(--s3);
  min-width: 0;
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
