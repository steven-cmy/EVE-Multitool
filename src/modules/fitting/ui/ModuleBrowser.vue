<template>
  <div class="browser">
    <div class="browser-tabs" role="tablist">
      <button
        v-for="item in tabs"
        :key="item.key"
        type="button"
        role="tab"
        class="browser-tab"
        :class="{ 'is-active': tab === item.key }"
        :aria-selected="tab === item.key"
        @click="tab = item.key"
      >
        {{ item.label }}
      </button>
    </div>

    <label class="browser-search">
      <span class="browser-search-icon" aria-hidden="true">⌕</span>
      <input
        v-model="query"
        type="search"
        :placeholder="i18n.t('fitting.browser.search')"
        autocomplete="off"
        spellcheck="false"
      />
    </label>

    <div
      v-if="tab === 'charges' && chargeModules && chargeModules.length > 0"
      class="browser-chargers"
      role="group"
      :aria-label="i18n.t('fitting.browser.chargeModules')"
    >
      <button
        v-for="mod in chargeModules"
        :key="mod.typeID"
        type="button"
        class="browser-charger"
        :class="{ 'is-active': chargeFilterTypeID === mod.typeID }"
        v-tip="mod.moduleName"
        :aria-pressed="chargeFilterTypeID === mod.typeID"
        @click="toggleChargeFilter(mod.typeID)"
      >
        <img :src="iconUrl(mod.typeID)" alt="" loading="lazy" />
      </button>
    </div>

    <div v-if="tab === 'hulls'" class="browser-toggles">
      <label :class="{ 'is-disabled': savedShipIDs.size === 0 }">
        <input v-model="fittedShipsOnly" type="checkbox" :disabled="savedShipIDs.size === 0" />
        {{ i18n.t('fitting.browser.fittedShipsOnly') }}
      </label>
    </div>

    <div v-if="loadError" class="browser-note is-error">{{ loadError }}</div>

    <!-- 和游戏一样的一排图标开关：低槽、中槽、高槽、改装件，然后是资源筛选 -->
    <div v-if="tab === 'modules'" class="browser-filters">
      <button
        v-for="item in slotToggles"
        :key="item.kind"
        type="button"
        class="browser-flt"
        :class="{ 'is-on': slotFilter === item.kind }"
        v-tip="item.label"
        :aria-label="item.label"
        :aria-pressed="slotFilter === item.kind"
        @click="emit('set-slot-filter', slotFilter === item.kind ? undefined : item.kind)"
      >
        <img class="browser-flt-art" :src="clientArtUrl(item.art)" alt="" />
        <img
          v-if="slotFilter === item.kind"
          class="browser-flt-check"
          :src="clientArtUrl('checksmall')"
          alt=""
        />
      </button>
      <span class="browser-flt-gap"></span>
      <label
        class="browser-flt"
        :class="{ 'is-on': remainingOnly, 'is-disabled': !resources }"
        v-tip="i18n.t('fitting.browser.fitsRemaining')"
      >
        <input
          v-model="remainingOnly"
          type="checkbox"
          :disabled="!resources"
          :aria-label="i18n.t('fitting.browser.fitsRemaining')"
        />
        <img class="browser-flt-art" :src="clientArtUrl('filtericonresources')" alt="" />
        <img
          v-if="remainingOnly"
          class="browser-flt-check"
          :src="clientArtUrl('checksmall')"
          alt=""
        />
      </label>
      <label
        class="browser-flt"
        :class="{ 'is-on': totalOnly, 'is-disabled': !resources }"
        v-tip="i18n.t('fitting.browser.fitsTotal')"
      >
        <input
          v-model="totalOnly"
          type="checkbox"
          :disabled="!resources"
          :aria-label="i18n.t('fitting.browser.fitsTotal')"
        />
        <img class="browser-flt-art" :src="clientArtUrl('filtericonresources')" alt="" />
        <span class="browser-flt-mark" aria-hidden="true">{{
          i18n.t('fitting.browser.totalMark')
        }}</span>
        <img v-if="totalOnly" class="browser-flt-check" :src="clientArtUrl('checksmall')" alt="" />
      </label>
    </div>

    <!-- 上面没有图标的槽位（子系统、服务）用文字条 -->
    <div
      v-if="
        slotFilter && !(tab === 'modules' && slotToggles.some((item) => item.kind === slotFilter))
      "
      class="browser-filter"
    >
      <span>{{ i18n.t('fitting.browser.filterSlot', { slot: slotLabel }) }}</span>
      <button type="button" class="browser-filter-clear" @click="emit('clear-slot-filter')">
        ×
      </button>
    </div>

    <div v-if="slotFilter && !query && tab === 'modules' && rows.length === 0" class="browser-note">
      {{ i18n.t('fitting.browser.slotHint', { slot: slotLabel }) }}
    </div>

    <div class="browser-list" @mouseover="onHover" @mouseleave="fitHover = undefined">
      <!-- 游戏内装配（装配页放进来），然后是保存在浏览器里的 -->
      <slot v-if="tab === 'hulls'" name="fits" :query="query" />
      <template v-if="tab === 'hulls' && !query && savedFits.length > 0">
        <div class="browser-heading">{{ i18n.t('fitting.browser.saved') }}</div>
        <button
          v-for="saved in savedFits"
          :key="saved.id"
          type="button"
          class="browser-row"
          @click="emit('load-saved', saved.id)"
        >
          <span class="browser-row-name">{{ saved.name }}</span>
        </button>
      </template>
      <div v-if="tab === 'hulls' && !query" class="browser-heading">
        {{ i18n.t('fitting.browser.hulls') }}
      </div>

      <div v-if="tab === 'charges' && activeChargeContext" class="browser-heading">
        {{ i18n.t('fitting.browser.chargesFor', { module: activeChargeContext.moduleName }) }}
      </div>
      <div v-else-if="tab === 'charges' && !query" class="browser-note">
        {{ i18n.t('fitting.browser.chargeHint') }}
      </div>

      <div v-if="loading" class="browser-note">{{ i18n.t('fitting.browser.loading') }}</div>

      <template v-for="row in rows" :key="row.key">
        <button
          v-if="row.kind === 'group'"
          type="button"
          class="browser-row browser-group"
          :style="{ paddingLeft: `${8 + row.depth * 14}px` }"
          :aria-expanded="row.open"
          @click="toggle(row.id)"
        >
          <span class="browser-caret" :class="{ 'is-open': row.open }" aria-hidden="true">▸</span>
          <CrumbIcon
            v-if="tab !== 'hulls' || row.depth > 0"
            :icon-id="row.iconId"
            :icon-type-id="row.iconTypeId"
          />
          <span class="browser-row-name">{{ row.label }}</span>
        </button>
        <template v-else>
          <n-tooltip
            trigger="hover"
            :delay="400"
            placement="right"
            :keep-alive-on-hover="false"
            :disabled="fitDrag !== undefined"
          >
            <template #trigger>
              <button
                type="button"
                class="browser-row browser-type"
                data-own-names
                :data-type-id="row.id"
                :style="{ paddingLeft: `${8 + row.depth * 14}px` }"
                draggable="true"
                @dragstart="dragStart($event, row.id)"
                @dragend="endFitDrag"
                @click="onRowClick(row.id)"
                @dblclick="onRowDblClick(row.id)"
              >
                <img class="browser-icon" :src="iconUrl(row.id)" alt="" loading="lazy" />
                <span class="browser-row-name">{{ row.label }}</span>
              </button>
            </template>
            <ItemTooltip :typeID="row.id" />
          </n-tooltip>
        </template>
      </template>

      <div
        v-if="!loading && rows.length === 0 && (query || tab === 'charges')"
        class="browser-note"
      >
        {{ i18n.t('fitting.browser.empty') }}
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import { endFitDrag, fitDrag, fitHover, startFitDrag, type FitDrag } from './dragState';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { getImageUrl } from '@/core/images';
import {
  getMarketGroupMap,
  listGroupsByCategory,
  getRepresentativeTypes,
  getSearchRowMap,
  getTypeDogma,
  loadFittingIndexRows,
  FACTION_COLUMN,
  loadEmpires,
  pickLocale,
  searchRowName,
  searchTypes,
  type FittingIndexRow,
  type Localized,
  type RepresentativeTypes,
  type SdeGroup,
  type SdeMarketGroup,
  type SdeSearchRow,
} from '@/core/sde';
import { moduleSlotKind, slotKindFromCode } from '@/modules/fitting/domain/slots';
import {
  isStructureCategory,
  shipAllowed,
  type ShipInfo,
} from '@/modules/fitting/domain/shipFilter';
import { empireIconIds, groupShipsByEmpire } from '@/modules/fitting/domain/shipFactions';
import type { RackKind } from '@/modules/fitting/domain/model';
import ItemTooltip from '@/modules/fitting/ui/ItemTooltip.vue';
import CrumbIcon from '@/shared/type/CrumbIcon.vue';
import { clientArtUrl } from '@/modules/fitting/ui/clientArt';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { keepOnBack } from '@/shared/back/pageMemory';

export type BrowserTab = 'hulls' | 'modules' | 'charges';

const props = defineProps<{
  savedFits: { id: string; name: string; shipTypeID?: number }[];
  /** 游戏内装配用到的舰船，和 `savedFits` 一起算作有装配的舰船 */
  gameShipTypes?: number[];
  /** 当前是从列表里点开的游戏内装配：换船时留在“舰船和装配”，可以接着看下一个 */
  stayOnHulls?: boolean;
  /** 当前选中的装备能装的弹药组；没有时弹药标签显示整棵市场树 */
  chargeContext?: { groups: number[]; size?: number; moduleName: string };
  /** 环里能装弹药的装备（按类型去重）；点图标可过滤出它能装的所有弹药 */
  chargeModules?: { typeID: number; groups: number[]; size?: number; moduleName: string }[];
  /** 外部要求切换标签（例如选中了装备后切到弹药） */
  requestedTab?: BrowserTab;
  /** 选中槽位后只显示该槽位能装的装备 */
  slotFilter?: RackKind;
  /** 当前装配的 CPU/PG/校准 已用与总量；用于资源过滤开关 */
  resources?: {
    cpu: { used: number; total: number };
    power: { used: number; total: number };
    calibration: { used: number; total: number };
  };
  /** 当前舰船（用于隐藏装不上这艘船的装备） */
  ship?: ShipInfo;
}>();

const emit = defineEmits<{
  ship: [typeID: number];
  module: [typeID: number, categoryID: number];
  charge: [typeID: number];
  'load-saved': [id: string];
  'clear-slot-filter': [];
  'set-slot-filter': [kind: RackKind | undefined];
}>();

const i18n = useI18n();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getNameLang());

const TAB_CATEGORIES: Record<BrowserTab, number[]> = {
  hulls: [6, 65],
  modules: [7, 18, 20, 22, 23, 32, 65, 66, 87],
  charges: [8],
};
/** 选中建筑时，装备标签只列建筑装备和 Standup 舰载机（控制塔、可部署物等装不上） */
const STRUCTURE_MODULE_CATEGORIES = [66, 87];
const tabCategories = (value: BrowserTab): number[] =>
  value === 'modules' && isStructureCategory(props.ship?.categoryID)
    ? STRUCTURE_MODULE_CATEGORIES
    : TAB_CATEGORIES[value];

/** 市场树里“舰船”根分组的 id */
const SHIPS_MARKET_GROUP = 4;

const tab = ref<BrowserTab>('hulls');
const fittedShipsOnly = ref(false);
const savedShipIDs = computed(
  () =>
    new Set(
      [...props.savedFits.map((fit) => fit.shipTypeID), ...(props.gameShipTypes ?? [])].filter(
        (id): id is number => typeof id === 'number' && id > 0,
      ),
    ),
);
const query = ref('');
const loading = ref(true);
const loadError = ref<string>();
const expanded = ref<Set<number>>(new Set());
const keptTab = keepOnBack('fit.browser.tab', tab);
keepOnBack('fit.browser.fittedShipsOnly', fittedShipsOnly);
keepOnBack('fit.browser.query', query);
keepOnBack('fit.browser.expanded', expanded);

let indexRows: FittingIndexRow[] = [];
let rowByType = new Map<number, FittingIndexRow>();
let searchRows = new Map<number, SdeSearchRow>();
let marketGroups = new Map<number, SdeMarketGroup>();
/** 舰船（category 6）和建筑（category 65）下的组，按物品浏览器“分类列表”的结构显示 */
let shipGroups: SdeGroup[] = [];
let structureGroups: SdeGroup[] = [];
/** 帝国 factionID → 名称；索引较旧时为空，此时舰船直接平铺在船组下 */
let empires = new Map<number, Localized>();
/** 帝国 factionID → 势力图标 iconID */
let empireIcons = new Map<number, number>();
const ready = ref(false);
/** 分组图标用的代表物品；加载失败或未到时分组显示通用图标 */
const representatives = ref<RepresentativeTypes>();

const tabs = computed(() => [
  { key: 'hulls' as const, label: i18n.t('fitting.browser.hullsTab') },
  { key: 'modules' as const, label: i18n.t('fitting.browser.modulesTab') },
  { key: 'charges' as const, label: i18n.t('fitting.browser.chargesTab') },
]);

const typeName = (typeID: number): string => {
  const row = searchRows.get(typeID);
  if (!row) {
    return String(typeID);
  }
  return searchRowName(row, lang.value) || String(typeID);
};

const groupName = (group: SdeMarketGroup): string => pickLocale(group.name, lang.value);

const iconUrl = (typeID: number): string => {
  try {
    return getImageUrl({ id: typeID, category: 'types', variation: 'icon', size: 32 });
  } catch {
    return '';
  }
};

/** 当前标签里每个市场分组下的 typeID */
const typesByGroup = computed(() => {
  const map = new Map<number, number[]>();
  if (!ready.value) {
    return map;
  }
  const categories = new Set(tabCategories(tab.value));
  // 装备标签的槽位和资源筛选收窄分组树本身，没有剩下物品的分组不显示
  const rack = tab.value === 'modules' ? props.slotFilter : undefined;
  for (const row of indexRows) {
    if (!categories.has(row[1]) || (row[4] <= 0 && tab.value !== 'hulls')) {
      continue;
    }
    if (!shipAllowed(row, props.ship, rackFromCode(row[5]))) {
      continue;
    }
    if (rack && (![7, 32, 66].includes(row[1]) || rackFromCode(row[5]) !== rack)) {
      continue;
    }
    if (tab.value === 'modules' && !passesResource(row[0])) {
      continue;
    }
    if (tab.value === 'hulls' && fittedShipsOnly.value && !savedShipIDs.value.has(row[0])) {
      continue;
    }
    // 舰船按船组分，其余按市场分组
    const key = tab.value === 'hulls' ? row[2] : row[4];
    const list = map.get(key) ?? [];
    list.push(row[0]);
    map.set(key, list);
  }
  return map;
});

/** 含有可显示物品的分组（包括它们的所有上级） */
const usedGroups = computed(() => {
  const used = new Set<number>();
  for (const groupID of typesByGroup.value.keys()) {
    let current: SdeMarketGroup | undefined = marketGroups.get(groupID);
    let depth = 0;
    while (current && !used.has(current.marketGroupID) && depth < 20) {
      used.add(current.marketGroupID);
      current =
        current.parentGroupID === undefined ? undefined : marketGroups.get(current.parentGroupID);
      depth++;
    }
  }
  return used;
});

const childGroups = computed(() => {
  const children = new Map<number | undefined, SdeMarketGroup[]>();
  for (const id of usedGroups.value) {
    const group = marketGroups.get(id);
    if (!group) {
      continue;
    }
    const parent =
      group.parentGroupID !== undefined && usedGroups.value.has(group.parentGroupID)
        ? group.parentGroupID
        : undefined;
    const list = children.get(parent) ?? [];
    list.push(group);
    children.set(parent, list);
  }
  // 舰船标签不显示顶层的“舰船”大分类，直接从各舰船分类开始
  if (tab.value === 'hulls') {
    const roots = children.get(undefined) ?? [];
    children.set(
      undefined,
      roots.flatMap((group) =>
        group.marketGroupID === SHIPS_MARKET_GROUP
          ? (children.get(group.marketGroupID) ?? [group])
          : [group],
      ),
    );
  }
  for (const list of children.values()) {
    list.sort((a, b) => groupName(a).localeCompare(groupName(b), lang.value));
  }
  return children;
});

interface BrowserRow {
  key: string;
  kind: 'group' | 'type';
  id: number;
  depth: number;
  label: string;
  open?: boolean;
  /** 分组行的图标：SDE iconID 与代表物品，和市场列表同一套回退 */
  iconId?: number;
  iconTypeId?: number;
}

/** 弹药能否装进当前选中的装备（按弹药组；尺寸只在名称带 S/M/L/XL 后缀时比较） */
const SIZE_BY_SUFFIX: Record<string, number> = { S: 1, M: 2, L: 3, XL: 4 };

const chargeFilterTypeID = ref<number>();
/** 手动取消装备图标后，连同“当前选中装备”的弹药过滤一起去掉，直到换了选中装备 */
const chargeFilterOff = ref(false);
const toggleChargeFilter = (typeID: number) => {
  if (chargeFilterTypeID.value === typeID) {
    chargeFilterTypeID.value = undefined;
    chargeFilterOff.value = true;
  } else {
    chargeFilterTypeID.value = typeID;
    chargeFilterOff.value = false;
  }
};
/** 手动点选的装备图标优先，其次是当前选中的装备；手动取消后不再过滤 */
const activeChargeContext = computed(() => {
  const picked = props.chargeModules?.find((mod) => mod.typeID === chargeFilterTypeID.value);
  if (picked) {
    return picked;
  }
  return chargeFilterOff.value ? undefined : props.chargeContext;
});
watch(
  () => {
    const context = props.chargeContext;
    return context ? `${context.moduleName}|${context.groups.join(',')}|${context.size ?? ''}` : '';
  },
  () => {
    chargeFilterOff.value = false;
  },
);
watch(
  () => props.chargeModules,
  (modules) => {
    if (
      chargeFilterTypeID.value !== undefined &&
      !modules?.some((m) => m.typeID === chargeFilterTypeID.value)
    ) {
      chargeFilterTypeID.value = undefined;
    }
  },
);

const chargeAllowed = (typeID: number): boolean => {
  const context = activeChargeContext.value;
  if (!context) {
    return true;
  }
  const row = rowByType.get(typeID);
  if (!row || !context.groups.includes(row[2])) {
    return false;
  }
  if (context.size !== undefined) {
    const suffix = /\s(S|M|L|XL)$/.exec(searchRows.get(typeID)?.[1] ?? '')?.[1];
    if (suffix && SIZE_BY_SUFFIX[suffix] !== context.size) {
      return false;
    }
  }
  return true;
};

const flatTypes = (ids: number[], depth: number): BrowserRow[] =>
  ids
    .map((id) => ({ id, label: typeName(id) }))
    .sort((a, b) => a.label.localeCompare(b.label, lang.value))
    .map(({ id, label }) => ({ key: `t${id}`, kind: 'type' as const, id, depth, label }));

const searchResults = ref<number[]>([]);
let searchToken = 0;

const SLOT_LABEL_KEY: Record<RackKind, string> = {
  high: 'high',
  medium: 'mid',
  low: 'low',
  rig: 'rig',
  subsystem: 'subsystem',
  service: 'service',
};

/** 有图标的槽位筛选，顺序和游戏一样 */
const SLOT_TOGGLES = [
  { kind: 'low', art: 'filtericonlowslot' },
  { kind: 'medium', art: 'filtericonmediumslot' },
  { kind: 'high', art: 'filtericonhighslot' },
  { kind: 'rig', art: 'filtericonrigslot' },
] as const;
const slotToggles = computed(() =>
  SLOT_TOGGLES.map((item) => ({
    ...item,
    label: i18n.t(`fitting.slots.${SLOT_LABEL_KEY[item.kind]}`),
  })),
);

const slotLabel = computed(() =>
  props.slotFilter ? i18n.t(`fitting.slots.${SLOT_LABEL_KEY[props.slotFilter]}`) : '',
);

const slotKindCache = new Map<number, RackKind | undefined>();

const rackFromCode = (code: number | undefined): RackKind | undefined => {
  const kind = slotKindFromCode(code);
  return kind === 'mid' ? 'medium' : (kind as RackKind | undefined);
};

const slotKindOf = async (typeID: number): Promise<RackKind | undefined> => {
  const cached = rackFromCode(rowByType.get(typeID)?.[5]);
  if (cached) {
    return cached;
  }
  if (slotKindCache.has(typeID)) {
    return slotKindCache.get(typeID);
  }
  const dogma = await getTypeDogma(typeID).catch(() => undefined);
  const kind = moduleSlotKind((dogma?.dogmaEffects ?? []).map((effect) => effect.effectID));
  const mapped: RackKind | undefined = kind === 'mid' ? 'medium' : (kind as RackKind | undefined);
  slotKindCache.set(typeID, mapped);
  return mapped;
};

const filterBySlot = async (ids: number[]): Promise<number[]> => {
  if (!props.slotFilter) {
    return ids;
  }
  const checks = await Promise.all(
    ids.slice(0, 150).map(async (id) => ((await slotKindOf(id)) === props.slotFilter ? id : 0)),
  );
  return checks.filter((id) => id > 0);
};

/** 两个资源过滤开关：剩余资源 / 总资源（独立开关，同时开启取交集） */
const remainingOnly = ref(false);
const totalOnly = ref(false);
keepOnBack('fit.browser.remaining', remainingOnly);
keepOnBack('fit.browser.total', totalOnly);

const resourceBasis = (basis: 'remaining' | 'total') => {
  const resources = props.resources;
  if (!resources) {
    return undefined;
  }
  if (basis === 'total') {
    return {
      cpu: resources.cpu.total,
      power: resources.power.total,
      calibration: resources.calibration.total,
    };
  }
  return {
    cpu: resources.cpu.total - resources.cpu.used,
    power: resources.power.total - resources.power.used,
    calibration: resources.calibration.total - resources.calibration.used,
  };
};

const rowFitsResources = (typeID: number, basis: 'remaining' | 'total'): boolean => {
  const row = rowByType.get(typeID);
  const limits = resourceBasis(basis);
  if (!row || !limits) {
    return true;
  }
  const cpu = row[6] ?? 0;
  const power = row[7] ?? 0;
  const calibration = row[8] ?? 0;
  return (
    cpu <= limits.cpu + 1e-9 &&
    power <= limits.power + 1e-9 &&
    calibration <= limits.calibration + 1e-9
  );
};

const passesResource = (typeID: number): boolean =>
  (!remainingOnly.value || rowFitsResources(typeID, 'remaining')) &&
  (!totalOnly.value || rowFitsResources(typeID, 'total'));

const dragOf = (typeID: number): FitDrag | undefined => {
  const row = rowByType.get(typeID);
  return (
    row && {
      source: 'outside',
      typeID,
      categoryID: row[1],
      slotKind: rackFromCode(row[5]) ?? slotKindCache.get(typeID),
    }
  );
};

/** 在列表上统一监听：行被换掉时鼠标没动，也会收到新位置的事件 */
const onHover = (event: MouseEvent) => {
  const typeID = Number(
    (event.target as Element | null)?.closest<HTMLElement>('[data-type-id]')?.dataset.typeId ?? 0,
  );
  if (fitDrag.value || fitHover.value?.typeID === typeID) {
    return;
  }
  fitHover.value = typeID ? dragOf(typeID) : undefined;
};
onBeforeUnmount(() => (fitHover.value = undefined));

const dragStart = (event: DragEvent, typeID: number) => {
  const drag = dragOf(typeID);
  if (!drag) {
    return;
  }
  const { categoryID, slotKind } = drag;
  startFitDrag(drag);
  event.dataTransfer?.setData(
    'application/x-eve-fit',
    JSON.stringify({ kind: 'type', typeID, categoryID, slotKind, name: typeName(typeID) }),
  );
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'copy';
    const icon = new Image();
    icon.src = iconUrl(typeID);
    icon.style.cssText =
      'position:fixed;top:-200px;left:-200px;width:40px;height:40px;pointer-events:none;';
    document.body.appendChild(icon);
    event.dataTransfer.setDragImage(icon, 20, 20);
    window.setTimeout(() => icon.remove(), 0);
  }
};

// 数据加载完、换船后也要重算：加载期间就输入的搜索词否则会一直停在“没有找到”
watch(
  [
    query,
    tab,
    () => props.slotFilter,
    remainingOnly,
    totalOnly,
    () => props.resources,
    () => props.ship,
    ready,
  ],
  async () => {
    const text = query.value.trim();
    const token = ++searchToken;
    if (!text) {
      searchResults.value = [];
      return;
    }
    const found = await searchTypes(text, 400).catch(() => [] as SdeSearchRow[]);
    if (token !== searchToken) {
      return;
    }
    const categories = new Set(tabCategories(tab.value));
    const ids = found
      .map((row) => row[0])
      .filter((id) => {
        const row = rowByType.get(id);
        return (
          row !== undefined &&
          categories.has(row[1]) &&
          (tab.value !== 'charges' || chargeAllowed(id)) &&
          (tab.value === 'charges' || shipAllowed(row, props.ship, rackFromCode(row[5]))) &&
          (!fittedShipsOnly.value || tab.value !== 'hulls' || savedShipIDs.value.has(id)) &&
          passesResource(id)
        );
      });
    const filtered = props.slotFilter && tab.value === 'modules' ? await filterBySlot(ids) : ids;
    searchResults.value = filtered.slice(0, 150);
  },
);

/** 子分类的行 id：负数，和船组 id、市场分组 id 都不冲突 */
const factionRowId = (groupID: number, factionID: number): number =>
  -(groupID * 1_000_000 + factionID);

/** 船组下按势力分子分类：四大帝国和“非帝国”，名称后标注舰船数 */
const factionRows = (groupID: number, ids: number[]): BrowserRow[] => {
  if (empires.size === 0) {
    return flatTypes(ids, 1);
  }
  const names = new Map(
    [...empires].map(([faction, name]) => [faction, pickLocale(name, lang.value)]),
  );
  const result: BrowserRow[] = [];
  for (const bucket of groupShipsByEmpire(
    ids,
    (id) => rowByType.get(id)?.[FACTION_COLUMN] ?? 0,
    names,
    i18n.t('fitting.browser.nonEmpire'),
    lang.value,
  )) {
    const id = factionRowId(groupID, bucket.faction);
    const open = expanded.value.has(id);
    result.push({
      key: `f${groupID}:${bucket.faction}`,
      kind: 'group',
      id,
      depth: 1,
      label: `${bucket.label} [${bucket.ids.length}]`,
      open,
      iconId: empireIcons.get(bucket.faction),
    });
    if (open) {
      result.push(...flatTypes(bucket.ids, 2));
    }
  }
  return result;
};

const rows = computed<BrowserRow[]>(() => {
  if (!ready.value) {
    return [];
  }
  if (query.value.trim()) {
    return searchResults.value.map((id) => ({
      key: `s${id}`,
      kind: 'type' as const,
      id,
      depth: 0,
      label: typeName(id),
    }));
  }

  // 选中了装备：弹药标签直接列出能装的弹药，不用逐层展开
  if (tab.value === 'charges' && activeChargeContext.value) {
    const ids = indexRows
      .filter((row) => row[1] === 8 && chargeAllowed(row[0]))
      .map((row) => row[0]);
    return flatTypes(ids, 0);
  }

  const result: BrowserRow[] = [];
  if (tab.value === 'hulls') {
    const listed = (groups: SdeGroup[], structure: boolean) =>
      groups
        .filter((group) => typesByGroup.value.has(group.groupID))
        .map((group) => ({
          id: group.groupID,
          label: pickLocale(group.name, lang.value),
          structure,
        }))
        .sort((a, b) => a.label.localeCompare(b.label, lang.value));
    // 建筑排在舰船后面，不分势力
    const used = [...listed(shipGroups, false), ...listed(structureGroups, true)];
    for (const group of used) {
      const open = expanded.value.has(group.id);
      result.push({
        key: `g${group.id}`,
        kind: 'group',
        id: group.id,
        depth: 0,
        label: group.label,
        open,
      });
      if (open) {
        const ids = typesByGroup.value.get(group.id) ?? [];
        result.push(...(group.structure ? flatTypes(ids, 1) : factionRows(group.id, ids)));
      }
    }
    return result;
  }
  const walk = (parent: number | undefined, depth: number) => {
    for (const group of childGroups.value.get(parent) ?? []) {
      const open = expanded.value.has(group.marketGroupID);
      result.push({
        key: `g${group.marketGroupID}`,
        kind: 'group',
        id: group.marketGroupID,
        depth,
        label: groupName(group),
        open,
        iconId: group.iconID,
        iconTypeId: representatives.value?.byMarketGroup.get(group.marketGroupID),
      });
      if (open) {
        walk(group.marketGroupID, depth + 1);
        result.push(...flatTypes(typesByGroup.value.get(group.marketGroupID) ?? [], depth + 1));
      }
    }
  };
  walk(undefined, 0);
  return result;
});

const toggle = (groupID: number) => {
  const next = new Set(expanded.value);
  if (next.has(groupID)) {
    next.delete(groupID);
  } else {
    next.add(groupID);
  }
  expanded.value = next;
};

let rowClickTimer: number | undefined;

const onRowClick = (typeID: number) => {
  if (rowClickTimer !== undefined) {
    window.clearTimeout(rowClickTimer);
  }
  rowClickTimer = window.setTimeout(() => {
    rowClickTimer = undefined;
    choose(typeID);
  }, 220);
};

const onRowDblClick = (typeID: number) => {
  if (rowClickTimer !== undefined) {
    window.clearTimeout(rowClickTimer);
    rowClickTimer = undefined;
  }
  choose(typeID);
};

const choose = (typeID: number) => {
  const row = rowByType.get(typeID);
  if (!row) {
    return;
  }
  if (row[1] === 6 || row[1] === 65) {
    emit('ship', typeID);
  } else if (row[1] === 8) {
    emit('charge', typeID);
  } else {
    emit('module', typeID, row[1]);
  }
};

/** 已选中舰船时右侧默认显示装备列表；没有舰船时回到舰船列表 */
let reopenTab = keptTab();
watch(
  () => props.ship?.typeID,
  (typeID) => {
    if (!typeID) {
      tab.value = 'hulls';
    } else if (!props.stayOnHulls) {
      // 后退回来后第一次载入装配，不算换船
      tab.value = reopenTab ?? 'modules';
      reopenTab = undefined;
    }
  },
  { immediate: true },
);

watch(
  () => props.requestedTab,
  (value) => {
    if (value) {
      tab.value = value;
    }
  },
);

onMounted(async () => {
  try {
    const [index, names, groups, hullGroups, upwellGroups, empireNames] = await Promise.all([
      loadFittingIndexRows(),
      getSearchRowMap(),
      getMarketGroupMap(),
      listGroupsByCategory(6),
      listGroupsByCategory(65),
      loadEmpires().catch(() => new Map<number, Localized>()),
    ]);
    empires = empireNames;
    empireIcons = empireIconIds(
      index
        .filter((row) => row[1] === 6)
        .map((row) => ({
          faction: row[FACTION_COLUMN] ?? 0,
          metaGroupID: row[3],
          marketIconID: groups.get(row[4])?.iconID,
        })),
      empireNames,
    );
    shipGroups = hullGroups;
    structureGroups = upwellGroups;
    indexRows = index;
    rowByType = new Map(index.map((row) => [row[0], row]));
    searchRows = names;
    marketGroups = groups;
    ready.value = true;
    // 图标是锦上添花：失败时保持通用图标
    getRepresentativeTypes()
      .then((value) => (representatives.value = value))
      .catch(() => undefined);
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
});
</script>

<style scoped>
.browser {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-height: 0;
  height: 100%;
}

.browser-tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 2px;
}

.browser-tab {
  padding: 7px 4px;
  border: 0;
  background: var(--panel-2);
  color: var(--muted);
  font: inherit;
  font-size: var(--t-md);
  cursor: pointer;
  clip-path: polygon(6px 0, calc(100% - 6px) 0, 100% 100%, 0 100%);
}

.browser-tab:hover {
  color: var(--text);
}

.browser-tab.is-active {
  background: #5e5230;
  color: #f2e9c9;
}

.browser-search {
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: 0 var(--s4);
  border: 1px solid var(--line);
  background: var(--panel-inset);
}

.browser-search:focus-within {
  border-color: var(--accent-dim);
}

.browser-search-icon {
  color: var(--muted);
}

.browser-chargers {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  margin: 0 var(--s4);
}

.browser-charger {
  display: inline-flex;
  padding: 2px;
  border: 1px solid var(--line);
  background: var(--panel-inset);
  cursor: pointer;
}

.browser-charger img {
  width: 24px;
  height: 24px;
}

.browser-charger.is-active {
  border-color: var(--accent-dim);
  background: rgba(94, 82, 48, 0.35);
}

.browser-filter {
  display: flex;
  align-items: center;
  gap: var(--s2);
  margin: 0 var(--s4);
  padding: 3px 6px;
  border: 1px solid #5e5230;
  background: rgba(94, 82, 48, 0.35);
  color: #e6d6a8;
  font-size: var(--t-sm);
}

.browser-toggles {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0 var(--s4);
  color: var(--muted);
  font-size: var(--t-sm);
}

.browser-toggles label {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}

.browser-toggles label.is-disabled {
  opacity: 0.45;
  cursor: default;
}

.browser-filters {
  display: flex;
  align-items: center;
  gap: 4px;
}

.browser-flt-gap {
  width: var(--s4);
}

.browser-flt {
  position: relative;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 1px solid transparent;
  background: transparent;
  cursor: pointer;
}

.browser-flt:hover,
.browser-flt:focus-within {
  border-color: var(--line-strong);
}

.browser-flt.is-on {
  border-color: #6b5830;
  background: #2a2415;
}

.browser-flt.is-disabled {
  opacity: 0.45;
  cursor: default;
}

.browser-flt input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.browser-flt-art {
  width: 28px;
  height: 28px;
}

.browser-flt-check {
  position: absolute;
  right: 1px;
  bottom: 1px;
  width: 12px;
  height: 12px;
}

.browser-flt-mark {
  position: absolute;
  top: 0;
  left: 2px;
  color: var(--muted);
  font-size: 10px;
}

.browser-filter span {
  flex: 1;
}

.browser-filter-clear {
  border: 0;
  background: transparent;
  color: #e6d6a8;
  cursor: pointer;
  font-size: var(--t-base);
  line-height: 1;
}

.browser-row[draggable='true'] {
  cursor: grab;
}

.browser-search input {
  flex: 1;
  min-width: 0;
  padding: 8px 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: var(--t-md);
}

.browser-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
}

.browser-heading {
  padding: var(--s4) var(--s4) var(--s2);
  color: var(--muted);
  font-size: var(--t-sm);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.browser-note {
  padding: var(--s4);
  color: var(--muted);
  font-size: var(--t-sm);
}

.browser-note.is-error {
  color: var(--danger);
}

.browser-row {
  display: flex;
  align-items: center;
  gap: var(--s3);
  width: 100%;
  min-height: 28px;
  padding: 3px 8px;
  border: 0;
  background: transparent;
  color: var(--text-soft);
  font: inherit;
  font-size: var(--t-md);
  text-align: left;
  cursor: pointer;
}

.browser-row:hover,
.browser-row:focus-visible {
  background: var(--row-hover);
  color: var(--text);
  outline: none;
}

.browser-group {
  color: var(--text);
}

.browser-caret {
  display: inline-block;
  width: 10px;
  color: var(--muted);
  font-size: var(--t-sm);
  transition: transform 0.12s var(--ease);
}

.browser-caret.is-open {
  transform: rotate(90deg);
}

.browser-icon {
  width: 22px;
  height: 22px;
  flex: none;
}

.browser-row-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
