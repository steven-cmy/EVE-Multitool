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
        :title="mod.moduleName"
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

    <div v-if="tab === 'modules'" class="browser-toggles">
      <label :class="{ 'is-disabled': !resources }">
        <input v-model="remainingOnly" type="checkbox" :disabled="!resources" />
        {{ i18n.t('fitting.browser.fitsRemaining') }}
      </label>
      <label :class="{ 'is-disabled': !resources }">
        <input v-model="totalOnly" type="checkbox" :disabled="!resources" />
        {{ i18n.t('fitting.browser.fitsTotal') }}
      </label>
    </div>

    <div v-if="slotFilter" class="browser-filter">
      <span>{{ i18n.t('fitting.browser.filterSlot', { slot: slotLabel }) }}</span>
      <button type="button" class="browser-filter-clear" @click="emit('clear-slot-filter')">×</button>
    </div>

    <div v-if="slotFilter && slotListTruncated" class="browser-note">
      {{ i18n.t('fitting.browser.showingFirst', { count: 250 }) }}
    </div>

    <div v-if="slotFilter && !query && tab === 'modules' && rows.length === 0" class="browser-note">
      {{ i18n.t('fitting.browser.slotHint', { slot: slotLabel }) }}
    </div>

    <div class="browser-list">
      <!-- 已保存的装配（舰船和装配标签） -->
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
        <div class="browser-heading">{{ i18n.t('fitting.browser.hulls') }}</div>
      </template>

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
            :corporation-id="row.corporationId"
          />
          <span class="browser-row-name">{{ row.label }}</span>
        </button>
        <template v-else>
          <n-tooltip trigger="hover" :delay="400" placement="right">
            <template #trigger>
              <button
                type="button"
                class="browser-row browser-type"
                :style="{ paddingLeft: `${8 + row.depth * 14}px` }"
                draggable="true"
                @dragstart="dragStart($event, row.id)"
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

      <div v-if="!loading && rows.length === 0 && (query || tab === 'charges')" class="browser-note">
        {{ i18n.t('fitting.browser.empty') }}
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { getImageUrl } from '@/api/eis';
import {
  getMarketGroupMap,
  listGroupsByCategory,
  getRepresentativeTypes,
  getSearchRowMap,
  getTypeDogma,
  loadFittingIndexRows,
  FACTION_COLUMN,
  loadFactions,
  loadRaceFactions,
  loadRaceNames,
  pickLocale,
  searchTypes,
  type FittingIndexRow,
  type FactionInfo,
  type Localized,
  RACE_COLUMN,
  type RepresentativeTypes,
  type SdeGroup,
  type SdeMarketGroup,
  type SdeSearchRow,
} from '@/api/sde';
import { moduleSlotKind, slotKindFromCode } from '@/tools/fitting/slots';
import { shipAllowed, type ShipInfo } from '@/tools/fitting/shipFilter';
import { groupShipsByRace, isSpecialEdition } from '@/tools/fitting/shipRaces';
import type { RackKind } from '@/tools/fitting/model';
import ItemTooltip from '@/components/Fitting/ItemTooltip.vue';
import CrumbIcon from '@/components/Type/CrumbIcon.vue';
import { useLanguageStore } from '@/stores/LanguageStore';

export type BrowserTab = 'hulls' | 'modules' | 'charges';

const props = defineProps<{
  savedFits: { id: string; name: string; shipTypeID?: number }[];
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
}>();

const i18n = useI18n();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const TAB_CATEGORIES: Record<BrowserTab, number[]> = {
  hulls: [6],
  modules: [7, 18, 20, 22, 23, 32, 65, 66, 87],
  charges: [8],
};

/** 市场树里“舰船”根分组的 id */
const SHIPS_MARKET_GROUP = 4;

const tab = ref<BrowserTab>('hulls');
const fittedShipsOnly = ref(false);
const savedShipIDs = computed(
  () =>
    new Set(
      props.savedFits
        .map((fit) => fit.shipTypeID)
        .filter((id): id is number => typeof id === 'number' && id > 0),
    ),
);
const query = ref('');
const loading = ref(true);
const loadError = ref<string>();
const expanded = ref<Set<number>>(new Set());

let indexRows: FittingIndexRow[] = [];
let rowByType = new Map<number, FittingIndexRow>();
let searchRows = new Map<number, SdeSearchRow>();
let marketGroups = new Map<number, SdeMarketGroup>();
/** 舰船分类（category 6）下的船组，按物品浏览器“分类列表”的结构显示 */
let shipGroups: SdeGroup[] = [];
/** raceID → 种族名；索引较旧时为空，此时舰船只按船组分 */
let raceNames = new Map<number, Localized>();
/** factionID → 名称与图标 */
let factions = new Map<number, FactionInfo>();
/** raceID → 该种族舰船最常见的 factionID（用它的图标当种族图标） */
let raceFactions = new Map<number, number>();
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
  return (
    row[5]?.[lang.value] ||
    (lang.value === 'zh' ? row[2] || row[1] : row[1] || row[2]) ||
    String(typeID)
  );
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
  const categories = new Set(TAB_CATEGORIES[tab.value]);
  for (const row of indexRows) {
    if (!categories.has(row[1]) || (row[4] <= 0 && tab.value !== 'hulls')) {
      continue;
    }
    if (!shipAllowed(row, props.ship, rackFromCode(row[5]))) {
      continue;
    }
    if (
      tab.value === 'hulls' &&
      fittedShipsOnly.value &&
      !savedShipIDs.value.has(row[0])
    ) {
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
      current = current.parentGroupID === undefined ? undefined : marketGroups.get(current.parentGroupID);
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
    const parent = group.parentGroupID !== undefined && usedGroups.value.has(group.parentGroupID)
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
  /** 势力公司（官方图片服务里的势力徽标） */
  corporationId?: number;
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
    if (chargeFilterTypeID.value !== undefined && !modules?.some((m) => m.typeID === chargeFilterTypeID.value)) {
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
};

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
  const mapped: RackKind | undefined =
    kind === 'mid' ? 'medium' : (kind as RackKind | undefined);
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

const slotModuleIDs = computed(() => {
  if (!props.slotFilter || tab.value !== 'modules' || !ready.value) {
    return [];
  }
  const kind = props.slotFilter;
  const ids = indexRows
    .filter(
      (row) =>
        (row[1] === 7 || row[1] === 32) &&
        rackFromCode(row[5]) === kind &&
        shipAllowed(row, props.ship, kind) &&
        passesResource(row[0]),
    )
    .map((row) => row[0])
    .sort((a, b) => typeName(a).localeCompare(typeName(b), lang.value));
  return ids;
});

const SLOT_LIST_LIMIT = 250;
const slotListTruncated = computed(() => slotModuleIDs.value.length > SLOT_LIST_LIMIT);

const dragStart = (event: DragEvent, typeID: number) => {
  const row = rowByType.get(typeID);
  if (!row) {
    return;
  }
  const slotKind = rackFromCode(row[5]) ?? slotKindCache.get(typeID);
  event.dataTransfer?.setData(
    'application/x-eve-fit',
    JSON.stringify({ kind: 'type', typeID, categoryID: row[1], slotKind, name: typeName(typeID) }),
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

watch(
  [query, tab, () => props.slotFilter, remainingOnly, totalOnly, () => props.resources],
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
    const categories = new Set(TAB_CATEGORIES[tab.value]);
    const ids = found
      .map((row) => row[0])
      .filter((id) => {
        const row = rowByType.get(id);
        return (
          row !== undefined &&
          categories.has(row[1]) &&
          (tab.value !== 'charges' || chargeAllowed(id)) &&
          (tab.value === 'charges' ||
            shipAllowed(row, props.ship, rackFromCode(row[5]))) &&
          (!fittedShipsOnly.value ||
            tab.value !== 'hulls' ||
            savedShipIDs.value.has(id)) &&
          passesResource(id)
        );
      });
    const filtered = props.slotFilter && tab.value === 'modules' ? await filterBySlot(ids) : ids;
    searchResults.value = filtered.slice(0, 150);
  },
);

/**
 * 子分组的行 id：负数，和船组 id、市场分组 id 都不冲突。
 * special 区分普通 / 特别版里的同一个键（种族 id 和势力 id 数值上会重叠）。
 */
const SPECIAL_ROW = 9_999_999;
const raceRowId = (groupID: number, key: number, special = false): number =>
  -(groupID * 10_000_000 + (special ? 5_000_000 : 0) + key);

const raceName = (raceID: number): string =>
  raceID > 0 ? pickLocale(raceNames.get(raceID), lang.value) || String(raceID) : i18n.t('fitting.browser.raceOther');

const factionName = (factionID: number): string =>
  factionID > 0
    ? pickLocale(factions.get(factionID)?.name, lang.value) || String(factionID)
    : i18n.t('fitting.browser.raceOther');

/** 种族：用该种族最常见势力的图标；特别版：用舰船自己的势力。SDE 没有图标时再回退到舰船图标 */
const factionIcon = (factionID: number | undefined, fallbackTypeID: number) => {
  const info = factionID ? factions.get(factionID) : undefined;
  return {
    iconId: info?.iconID || undefined,
    corporationId: info?.corporationID || undefined,
    iconTypeId: fallbackTypeID,
  };
};

/**
 * 一组舰船分成子分组，depth 是子分组行的缩进层级。
 * 普通舰船按 SDE 的 raceID 分；特别版按 factionID 分（海军型是各帝国，海盗版是 Angel、Guristas 等）。
 */
const raceLevel = (groupID: number, ids: number[], depth: number, special: boolean): BrowserRow[] => {
  const result: BrowserRow[] = [];
  const column = special ? FACTION_COLUMN : RACE_COLUMN;
  for (const bucket of groupShipsByRace(
    ids,
    (id) => rowByType.get(id)?.[column] ?? 0,
    special ? factionName : raceName,
    lang.value,
  )) {
    const id = raceRowId(groupID, bucket.race, special);
    const open = expanded.value.has(id);
    result.push({
      key: `r${groupID}:${special ? 's' : 'n'}:${bucket.race}`,
      kind: 'group',
      id,
      depth,
      label: bucket.label,
      open,
      ...factionIcon(special ? bucket.race : raceFactions.get(bucket.race), bucket.ids[0]),
    });
    if (open) {
      result.push(...flatTypes(bucket.ids, depth + 1));
    }
  }
  return result;
};

/**
 * 船组下的舰船：先按势力（SDE 的 raceID）分子分组，特别版（SDE 的 metaGroupID：故事线、势力、官员、死亡空间）
 * 单独放一个“特别版”子分组，里面再按势力（factionID）分；索引没有种族信息时直接平铺。
 */
const raceRows = (groupID: number, ids: number[]): BrowserRow[] => {
  if (raceNames.size === 0) {
    return flatTypes(ids, 1);
  }
  const specialSet = new Set(ids.filter((id) => isSpecialEdition(rowByType.get(id)?.[3])));
  const special = ids.filter((id) => specialSet.has(id));
  const result = raceLevel(
    groupID,
    ids.filter((id) => !specialSet.has(id)),
    1,
    false,
  );
  if (special.length > 0) {
    const id = raceRowId(groupID, SPECIAL_ROW);
    const open = expanded.value.has(id);
    result.push({
      key: `r${groupID}:special`,
      kind: 'group',
      id,
      depth: 1,
      label: i18n.t('fitting.browser.special'),
      open,
      iconTypeId: special[0],
    });
    if (open) {
      result.push(...raceLevel(groupID, special, 2, true));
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

  // 选中槽位：直接列出该槽位所有可装模块（受资源开关过滤）
  if (props.slotFilter && tab.value === 'modules') {
    return flatTypes(slotModuleIDs.value.slice(0, SLOT_LIST_LIMIT), 0);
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
    const used = shipGroups
      .filter((group) => typesByGroup.value.has(group.groupID))
      .map((group) => ({
        id: group.groupID,
        label: pickLocale(group.name, lang.value),
        iconId: group.iconID,
        iconTypeId: representatives.value?.byGroup.get(group.groupID),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, lang.value));
    for (const group of used) {
      const open = expanded.value.has(group.id);
      result.push({
        key: `g${group.id}`,
        kind: 'group',
        id: group.id,
        depth: 0,
        label: group.label,
        open,
        iconId: group.iconId,
        iconTypeId: group.iconTypeId,
      });
      if (open) {
        result.push(...raceRows(group.id, typesByGroup.value.get(group.id) ?? []));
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
  if (row[1] === 6) {
    emit('ship', typeID);
  } else if (row[1] === 8) {
    emit('charge', typeID);
  } else {
    emit('module', typeID, row[1]);
  }
};

/** 已选中舰船时右侧默认显示装备列表；没有舰船时回到舰船列表 */
watch(
  () => props.ship?.typeID,
  (typeID) => {
    tab.value = typeID ? 'modules' : 'hulls';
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
    const [index, names, groups, hullGroups, races, factionTable, raceFactionTable] = await Promise.all([
      loadFittingIndexRows(),
      getSearchRowMap(),
      getMarketGroupMap(),
      listGroupsByCategory(6),
      loadRaceNames().catch(() => new Map<number, Localized>()),
      loadFactions().catch(() => new Map<number, FactionInfo>()),
      loadRaceFactions().catch(() => new Map<number, number>()),
    ]);
    raceNames = races;
    factions = factionTable;
    raceFactions = raceFactionTable;
    shipGroups = hullGroups;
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
