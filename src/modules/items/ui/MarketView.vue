<template>
  <ItemBrowserLayout
    v-slot="{ crumbs }"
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
        <span class="panel-kicker">{{ marketName }}</span>
        <h1 v-if="title">{{ title }}</h1>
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
      <BrowserPath :crumbs="crumbs" />

      <n-tabs v-model:value="tab" type="line" class="market-tabs" :animated="false">
        <!-- key：详情第一次打开时才插进来，没有 key 会让分组列表重建、丢掉滚动位置 -->
        <n-tab-pane key="details" name="details" :tab="$t('marketBrowser.tabDetails')" display-directive="show:lazy">
          <div class="market-scroll">
            <template v-if="selectedType">
              <div class="details-head">
                <button
                  v-if="hasPreview"
                  type="button"
                  class="details-icon is-link"
                  :title="$t('types.tabs.preview')"
                  :aria-label="$t('types.tabs.preview')"
                  @click="selectType(selectedType.typeID, 'preview')"
                >
                  <TypeImage :typeid="selectedType.typeID" />
                </button>
                <span v-else class="details-icon"><TypeImage :typeid="selectedType.typeID" /></span>
                <h2>
                  {{ pickLocale(selectedType.name, lang)
                  }}<TypeIdTag
                    show-id
                    :type-id="selectedType.typeID"
                    :published="selectedType.published === true"
                  />
                </h2>
                <div class="details-tools">
                  <n-radio-group
                    v-if="blueprint.canSwitch.value"
                    :value="blueprint.kind.value"
                    size="small"
                    name="blueprint-kind"
                    @update:value="blueprint.choose"
                  >
                    <n-radio-button value="bp" :title="$t('types.blueprint.original')">BPO</n-radio-button>
                    <n-radio-button value="bpc" :title="$t('types.blueprint.copy')">BPC</n-radio-button>
                  </n-radio-group>
                  <n-button v-if="isShip" size="small" @click="openInFitting">
                    {{ $t('types.openInFitting') }}
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="quickbar.has(selectedType.typeID)"
                    @click="quickbar.add(selectedType.typeID)"
                  >
                    {{ quickbar.has(selectedType.typeID) ? $t('quickbar.inBar') : $t('quickbar.add') }}
                  </n-button>
                </div>
              </div>
              <!-- 和物品页同一套标签：描述、属性、技能、工业、被使用…以及市场（订单、行情分析） -->
              <TypeAttributes
                :key="`${selectedType.typeID}-${detailNonce}`"
                :type="selectedType"
                :initial-tab="initialTab"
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

        <n-tab-pane key="groups" name="groups" :tab="$t('marketBrowser.tabGroups')" display-directive="show:lazy">
          <div class="market-list">
            <div v-if="loading" class="data-list">
              <div v-for="index in 5" :key="`skeleton-${index}`" class="data-row-skeleton">
                <n-skeleton text style="width: 30%" />
              </div>
            </div>

            <BrowserList
              v-else-if="shownChildren.size > 0"
              :ids="childIds"
              :icon-url="childIcon"
            >
              <template #default="{ id }"><MarketGroupItem :group="childEntry(id)" /></template>
            </BrowserList>

            <BrowserList v-else-if="typeIds.length > 0" :ids="typeIds" :icon-url="typeIconUrl">
              <template #default="{ id }">
                <MarketGroupItem :type-id="id" :name="typeNames.get(id)" @select="selectType" />
              </template>
            </BrowserList>

            <div v-else class="empty-note">{{ $t('types.empty') }}</div>
          </div>
        </n-tab-pane>
      </n-tabs>
      <FinePrint class="market-note">{{ $t('marketBrowser.finePrint') }}</FinePrint>
    </section>
  </ItemBrowserLayout>
</template>

<script setup lang="ts">
import ItemBrowserLayout from '@/modules/items/ui/browse/ItemBrowserLayout.vue';
import { useRepresentatives } from '@/modules/items/ui/browse/useRepresentatives';
import BrowserPath from '@/modules/items/ui/browse/BrowserPath.vue';
import { computed, onBeforeUnmount, provide, ref, shallowRef, toRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  getGroup,
  getMarketGroup,
  getSearchRowMap,
  getType,
  getUnpublishedRows,
  listMarketGroupChildren,
  listRegions,
  pickLocale,
  pickText,
  searchRowName,
  type SdeMarketGroup,
  type SdeRegion,
  type SdeSearchRow,
  type SdeType,
} from '@/core/sde';
import { getMarketGroupTypeIds } from '@/core/capabilities/prices';
import { isGlobalMarketType } from '@/core/capabilities/prices/globalMarket';
import { getSystemRow, systemRowName, type SdeSystemSearchRow } from '@/core/industry';
import BrowserList from '@/modules/items/ui/browse/BrowserList.vue';
import MarketGroupItem, { type GroupEntry } from '@/modules/items/ui/market/MarketGroupItem.vue';
import TypeAttributes from '@/modules/items/ui/TypeAttributes.vue';
import { currentTabKey } from '@/core/modules/typeTabs';
import { useTypeTabs } from '@/modules/items/ui/tabs/useTypeTabs';
import { BLUEPRINT_KIND, useBlueprintView } from '@/modules/items/ui/useBlueprintKinds';
import { BLUEPRINT_ICON } from '@/shared/type/blueprintIcon';
import TypeImage from '@/shared/type/TypeImage.vue';
import TypeIdTag from '@/shared/type/TypeIdTag.vue';
import { crumbIconUrl, typeIconUrl } from '@/shared/type/iconUrl';
import { useRoute, useRouter } from 'vue-router';
import SystemSelect from '@/shared/market/SystemSelect.vue';
import { useMarketPageStore } from '@/shared/market/MarketPageStore';
import { applyDefaultLocation } from '@/shared/market/defaultLocation';
import { useBrowseStore } from '@/modules/items/store/BrowseStore';
import { useQuickbarStore } from '@/modules/items/store/QuickbarStore';
import FinePrint from '@/shared/ui/FinePrint.vue';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { keepOnBack } from '@/shared/back/pageMemory';

const props = defineProps({
  marketgroupid: {
    type: String,
    required: false,
  },
});

const i18n = useI18n();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getNameLang());
/** 数字格式和说明文字跟随界面语言 */
const uiLang = computed(() => langStore.getShortLocale() ?? 'en');

const loading = ref(true);
const error = ref<string>();
const notFound = ref(false);
const group = ref<SdeMarketGroup>();
const children = ref<SdeMarketGroup[]>([]);
/** 当前分组下的物品：默认只有已发布的，打开“显示未发布”后全部 */
const typeIds = ref<number[]>([]);
/** 搜索索引（打开“显示未发布”后含未发布的）：分组里有哪些物品、叫什么都从这里来，不用逐个请求 */
const searchRows = shallowRef<Map<number, SdeSearchRow>>();
const typeNames = computed(
  () =>
    new Map(
      typeIds.value.map((id) => {
        const row = searchRows.value?.get(id);
        return [id, row && searchRowName(row, lang.value)];
      }),
    ),
);
const showUnpublished = toRef(useBrowseStore(), 'showUnpublished');
const representatives = useRepresentatives(showUnpublished);
const quickbar = useQuickbarStore();
const market = useMarketPageStore();
void applyDefaultLocation();
const route = useRoute();
const router = useRouter();

/** 右侧两个标签：详情（所选物品的订单）/ 分组（当前分组下的物品，不分页，溢出滚动） */
const tab = ref<'details' | 'groups'>('details');
const keptTab = keepOnBack('market.tab', tab);
const selectedType = ref<SdeType>();
const { tabs: extraTabs, componentOf } = useTypeTabs(selectedType);
/** 蓝图：看原版还是拷贝，决定图标和衍生型列表里的图标 */
const blueprint = useBlueprintView(computed(() => selectedType.value?.typeID));
provide(BLUEPRINT_KIND, blueprint.kind);
provide(BLUEPRINT_ICON, (id) => (id === selectedType.value?.typeID ? blueprint.kind.value : undefined));
/** 有 3D 预览的物品，点顶部图标跳到预览 */
const hasPreview = computed(() => extraTabs.value.some((entry) => entry.key === 'preview'));

/** 左侧树定位：有分组按分组，没有就按所选物品自己的市场分组 */
const layoutGroupId = computed(
  () => (Number(props.marketgroupid) || undefined) ?? selectedType.value?.marketGroupID,
);
const isShip = ref(false);
const selectedCategoryId = ref<number>();
const openInFitting = () =>
  void router.push({ name: 'fitting', query: { ship: String(selectedType.value!.typeID) } });
const selectedId = computed(() => {
  const raw = Number(route.query.type);
  return Number.isFinite(raw) && raw > 0 ? raw : undefined;
});

/** 地址里指定的标签：对比 / 市场等；没指定时为空。nonce 让同一个物品再点按钮也能重新定位 */
const queryTab = () =>
  typeof route.query.tab === 'string' ? currentTabKey(route.query.tab) : undefined;
const detailTab = ref(queryTab());
/** 详情里先打开哪个标签：指定的 → 这类物品的主要标签（例如虫洞）→ 描述 */
const initialTab = computed(
  () => detailTab.value ?? extraTabs.value.find((entry) => entry.primary)?.key ?? 'description',
);
const detailNonce = ref(0);

/** 列表里的“详情”（description）不算指定标签，由物品决定先停在哪个 */
const selectType = (id: number, target = 'description') => {
  const next = target === 'description' ? undefined : target;
  detailTab.value = next;
  detailNonce.value += 1;
  void router.push({ query: { ...route.query, type: String(id), tab: next, scope: undefined } });
};
/** 地址里带着范围的（例如「NPC 出售」的链接）：只有看这个物品的这一次用，不改用户选的 */
watch(
  () => (route.query.scope === 'universe' ? selectedId.value : undefined),
  (id) => market.visit(id ? 'universe' : undefined),
  { immediate: true },
);
onBeforeUnmount(() => market.visit());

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
    const kept = keptTab();
    if (kept) tab.value = kept;
    else if (id) tab.value = 'details';
    else if (props.marketgroupid !== undefined) tab.value = 'groups';
  },
  { immediate: true },
);

// 前进 / 后退时，详情里的标签（描述 / 对比 / 市场）跟着地址走
watch(
  queryTab,
  (next) => {
    if (next !== detailTab.value) {
      detailTab.value = next;
      detailNonce.value += 1;
    }
  },
);

const groupId = computed(() => (props.marketgroupid ? Number(props.marketgroupid) : undefined));

const groupName = (entry: SdeMarketGroup) => pickLocale(entry.name, lang.value);

const fullText = (entry: SdeMarketGroup): string => pickText(entry.description, uiLang.value) ?? '';

/** 子分组，按名称排序；下面没有可显示物品的不显示（代表物品索引没加载好时先全部显示） */
const shownChildren = computed(
  () =>
    new Map(
      children.value
        .filter((child) => representatives.value?.byMarketGroup.has(child.marketGroupID) ?? true)
        .sort((a, b) => groupName(a).localeCompare(groupName(b)))
        .map((child) => [child.marketGroupID, child]),
    ),
);

const childIds = computed(() => [...shownChildren.value.keys()]);

const childEntry = (id: number): GroupEntry => {
  const child = shownChildren.value.get(id)!;
  return {
    to: { name: 'market-group', params: { marketgroupid: id } },
    name: groupName(child),
    description: fullText(child),
    iconId: child.iconID,
    iconTypeId: representatives.value?.byMarketGroup.get(id),
  };
};

const childIcon = (id: number) =>
  crumbIconUrl(
    shownChildren.value.get(id)?.iconID,
    representatives.value?.byMarketGroup.get(id),
    48,
  );

/** 标题：选中的物品，没选物品时是当前分组；都没有就只剩前面的小字 */
const title = computed(() => {
  if (selectedType.value) return pickLocale(selectedType.value.name, lang.value);
  return group.value ? groupName(group.value) : '';
});

/** 标题前的小字写明看的是哪里的市场，跟着地点和范围走 */
const systemRow = shallowRef<SdeSystemSearchRow>();
const regions = shallowRef<SdeRegion[]>([]);
watch(
  () => market.systemId,
  async (id) => {
    const row = await getSystemRow(id).catch(() => undefined);
    if (id === market.systemId) systemRow.value = row;
  },
  { immediate: true },
);
listRegions()
  .then((list) => (regions.value = list))
  .catch(() => undefined);

const marketName = computed(() => {
  // PLEX 等物品只有全宇宙统一市场，和所选地点无关
  const global = selectedType.value !== undefined && isGlobalMarketType(selectedType.value.typeID);
  if (global || market.mode === 'universe') return i18n.t('marketBrowser.titleUniverse');
  if (market.mode === 'region') {
    const region = regions.value.find((entry) => entry.regionID === market.location.regionId);
    return region
      ? i18n.t('marketBrowser.titleRegion', { name: pickLocale(region.name, lang.value) })
      : i18n.t('market.title');
  }
  return systemRow.value
    ? i18n.t('marketBrowser.titleSystem', { name: systemRowName(systemRow.value, lang.value) })
    : i18n.t('market.title');
});

const entryCount = computed(() => shownChildren.value.size || typeIds.value.length);

/** 物品记录（描述）和价格由看得见的行自己取，这里只要 id；索引取不到时退回问 ESI 再逐个过滤 */
const listGroupTypeIds = async (id: number): Promise<number[]> => {
  const include = showUnpublished.value;
  const [published, unpublished] = await Promise.all([
    getSearchRowMap().catch(() => undefined),
    include
      ? getUnpublishedRows().catch((err: unknown) => {
          console.error('[sde] unpublished types failed:', err);
          return [];
        })
      : [],
  ]);
  searchRows.value =
    published && unpublished.length > 0
      ? new Map([...published, ...unpublished.map((row): [number, SdeSearchRow] => [row[0], row])])
      : published;
  if (searchRows.value) {
    return [...searchRows.value.values()]
      .filter((row) => row[4] === id)
      .map((row) => row[0])
      .sort((a, b) => a - b);
  }
  const records = await Promise.all((await getMarketGroupTypeIds(id)).map((typeId) => getType(typeId)));
  return records.filter((type) => type && (include || type.published === true)).map((type) => type!.typeID);
};

let run = 0;
const load = async () => {
  const current = ++run;
  loading.value = true;
  error.value = undefined;
  notFound.value = false;
  children.value = [];
  typeIds.value = [];
  group.value = undefined;

  const id = groupId.value;
  try {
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

    if (entry.hasTypes) {
      const ids = await listGroupTypeIds(id);
      if (current !== run) return;
      typeIds.value = ids;
    } else {
      const list = await listMarketGroupChildren(id);
      if (current !== run) return;
      children.value = list;
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    if (current === run) loading.value = false;
  }
};

watch([groupId, showUnpublished], load, { immediate: true });
// 进入某个分组时切到分组标签；根页面没有分组，停在详情
watch(
  groupId,
  (id) => {
    if (id !== undefined && !selectedId.value) tab.value = 'groups';
  },
  { immediate: true },
);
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

/* 标签内容占满面板剩余高度：详情整块滚动，分组由虚拟列表自己滚动 */
.market-tabs {
  flex: 1;
  min-height: 0;
  padding: 0 var(--s4);
}

.market-tabs > :deep(.n-tab-pane) {
  flex: 1;
  min-height: 0;
}

.market-note {
  flex: none;
  margin: 0;
  padding: var(--s2) var(--s4);
}

.market-scroll,
.market-list {
  height: 100%;
}

.market-scroll {
  overflow-y: auto;
  overscroll-behavior: contain;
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

.details-icon.is-link {
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
}

.details-icon.is-link:hover,
.details-icon.is-link:focus-visible {
  outline: 1px solid var(--accent);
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
</style>
