<template>
  <aside class="preview" :class="{ stretch: fill }" :aria-label="$t('overview.preview.title')">
    <div class="scenes">
      <div class="chips" role="group" :aria-label="$t('overview.preview.sceneType')">
        <n-button
          v-for="item in CATEGORIES"
          :key="item"
          size="small"
          :type="item === category ? 'primary' : 'default'"
          :aria-pressed="item === category"
          @click="category = item"
          >{{ $t(`overview.preview.category.${item}`) }}</n-button
        >
        <n-popover trigger="click" placement="bottom-end" :width="420">
          <template #trigger>
            <n-button size="small" class="help" quaternary>{{
              $t('overview.preview.help')
            }}</n-button>
          </template>
          <div class="notes">
            <p>{{ $t('overview.preview.rotateHelp') }} {{ $t('overview.preview.combatHelp') }}</p>
            <p>{{ $t('overview.preview.combatNote', { range: LOCK_RANGE / 1000 }) }}</p>
            <p>{{ $t('overview.preview.note') }}</p>
          </div>
        </n-popover>
      </div>
      <n-radio-group v-model:value="scene" size="small" name="overview-scene">
        <n-radio v-for="item in SCENE_CATEGORIES[category]" :key="item" :value="item">{{
          $t(`overview.preview.scene.${item}`)
        }}</n-radio>
      </n-radio-group>
    </div>

    <div class="window">
      <div class="title">
        {{ $t('overview.preview.window') }} (<OverviewMarkup :text="tab?.overview ?? '—'" />)
      </div>
      <div class="tabs" role="tablist">
        <button
          v-for="(item, index) in profile.tabs"
          :key="index"
          type="button"
          role="tab"
          :aria-selected="index === active"
          :class="{ on: index === active }"
          :style="item.color ? { color: rgbToHex(item.color) } : undefined"
          @click="emit('activate', index)"
        >
          <OverviewMarkup :text="item.name || String(index + 1)" />
        </button>
      </div>
      <p v-if="list.kind === 'unknown'" class="hint inside">{{ $t('overview.preview.builtin') }}</p>
      <div class="scroll">
        <table :class="{ small: option('useSmallText') }">
          <thead>
            <tr>
              <th
                v-for="column in columns"
                :key="column"
                :class="{ num: NUMERIC.has(column) }"
                :aria-sort="
                  column !== sorting.column
                    ? 'none'
                    : sorting.ascending
                      ? 'ascending'
                      : 'descending'
                "
              >
                <button
                  type="button"
                  :title="$t('overview.preview.sortBy', { column: columnName(column) })"
                  :aria-label="$t('overview.preview.sortBy', { column: columnName(column) })"
                  @click="sorting = nextSorting(sorting, column)"
                >
                  <template v-if="column !== 'ICON'">{{ columnName(column) }}</template>
                  <span
                    v-if="column === sorting.column"
                    class="sort"
                    :class="{ down: !sorting.ascending }"
                    aria-hidden="true"
                  ></span>
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in listRows"
              :key="row.object.id"
              :class="{ hidden: isHidden(row.listed), selected: row.object.id === selectedID }"
              :title="isHidden(row.listed) ? $t(`overview.preview.why.${row.listed}`) : undefined"
              @click="choose(row.object.id, $event)"
            >
              <td
                v-for="(column, position) in columns"
                :key="column"
                :class="{ num: NUMERIC.has(column) }"
              >
                <span
                  v-if="position === 0 && row.background"
                  class="fill"
                  :class="{ 'overview-blink': row.background.blink }"
                  :style="{ background: backgroundCss(row.background.color) }"
                ></span>
                <span v-if="column === 'ICON'" class="icon">
                  <BracketIcon :icon="row.object.icon" :hostile="isHostile(row.object)" />
                  <ColorTag
                    v-if="row.flag"
                    class="flag"
                    :class="{ small: option('useSmallColorTags') }"
                    v-bind="row.flag"
                    :small="option('useSmallColorTags')"
                    :title="stateName(row.flag.state)"
                  />
                </span>
                <span v-else class="cell"
                  >{{ cell(row.object, column)
                  }}<small v-if="column === 'NAME' && combat.broadcasting.includes(row.object.id)">
                    {{ $t('overview.preview.broadcast') }}</small
                  ></span
                >
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="listRows.length === 0" class="hint inside">{{ $t('overview.preview.empty') }}</p>
      </div>
    </div>
    <div class="switches">
      <n-checkbox v-model:checked="showHidden">{{ $t('overview.preview.showHidden') }}</n-checkbox>
      <n-checkbox
        :checked="tab?.bracket === BRACKET_SHOW_ALL"
        :disabled="!tab"
        @update:checked="(on: boolean) => showAll(active, on)"
        >{{ $t('overview.tabs.showAll') }}</n-checkbox
      >
      <code>bracket: {{ tab?.bracket ?? 'null' }}</code>
    </div>
    <ShipTextToggle v-model:on="shipText" />
    <p v-if="space.kind === 'unknown'" class="hint">{{ $t('overview.preview.builtin') }}</p>
    <div
      ref="spaceBox"
      class="space"
      role="group"
      :aria-label="$t('overview.preview.space')"
      :class="{ dragging: view.dragging.value }"
      @pointerdown="view.down"
      @pointermove="view.move"
      @pointerup="view.stop"
      @pointercancel="view.stop"
      @click.capture="view.guard"
    >
      <SpaceOverlay
        :locked="pick(combat.locked)"
        :active-id="activeTarget"
        :crosshair="option('targetCrosshair')"
        :damage="option('showBiggestDamageDealers') ? pick(combat.damage) : []"
        :in-range="inRange"
      />
      <CombatHud
        :targets="targets"
        :active-id="activeTarget"
        :modules="current.modules"
        :states="moduleStates"
        :hairlines="option('showModuleHairlines')"
        @choose="choose"
        @module="clickShipModule"
      />
      <button
        v-for="row in spaceRows"
        :key="row.object.id"
        type="button"
        class="bracket"
        :class="{ selected: row.object.id === selectedID }"
        :style="{ left: `${row.at.x}%`, top: `${row.at.y}%` }"
        :aria-label="nameOf(row.object)"
        @click="choose(row.object.id, $event)"
        @mouseenter="hoveredID = row.object.id"
        @mouseleave="hoveredID = undefined"
      >
        <span class="icon">
          <BracketIcon :icon="row.object.icon" :hostile="isHostile(row.object)" />
          <ColorTag
            v-if="row.flag"
            class="flag"
            :class="{ small: option('useSmallColorTags') }"
            v-bind="row.flag"
            :small="option('useSmallColorTags')"
          />
        </span>
        <span v-if="hasText(row.object)" class="text" :class="{ left: row.at.x > 70 }">
          <OverviewMarkup :text="bracketLabel(profile, row.object, typeName(row.object))" />
          <span v-if="row.object.structure" class="sub">{{
            $t(`overview.preview.structure.${row.object.structure.state}`)
          }}</span>
        </span>
      </button>
      <n-button v-if="view.turned.value" size="tiny" class="reset" @click="view.reset">{{
        $t('overview.preview.resetView')
      }}</n-button>
    </div>

    <div v-if="selected" class="states">
      <n-checkbox
        :checked="combat.locked.includes(selected.id)"
        :disabled="!canLock(selected)"
        @update:checked="(on: boolean) => setLocked(selected!.id, on)"
        >{{ $t('overview.preview.locked', { name: nameOf(selected) }) }}</n-checkbox
      >
      <n-select
        :value="selected.states"
        :options="stateOptions"
        multiple
        filterable
        :filter="filterByName"
        max-tag-count="responsive"
        size="small"
        :aria-label="$t('overview.preview.statesOf', { name: nameOf(selected) })"
        @update:value="setStates"
      />
    </div>
  </aside>
</template>

<script setup lang="ts">
import { pickLocale } from '@/core/sde/locale';
import { filterByName } from '@/shared/names/filterByName';
import { computed, ref, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import {
  angularVelocity,
  backgroundCss,
  bracketLabel,
  displayName,
  formatDistance,
  judgeTarget,
  markOf,
  rgbToHex,
  takesMark,
  targetOf,
  visibleColumns,
  type Verdict,
} from '@/modules/overview/domain/preview';
import { canLock, healthOf, isRunning } from '@/modules/overview/domain/combat';
import { optionOn, type OptionKey } from '@/modules/overview/domain/options';
import { BRACKET_SHOW_ALL, type OverviewProfile } from '@/modules/overview/domain/profile';
import sampleNames from '@/modules/overview/domain/sampleNames.json';
import { isHostile, type SampleObject } from '@/modules/overview/domain/samples';
import {
  buildScene,
  SCENE_CATEGORIES,
  SCENE_IDS,
  type Scene,
  type SceneCategory,
  type SceneID,
} from '@/modules/overview/domain/scenes';
import {
  compareRows,
  DEFAULT_SORTING,
  nextSorting,
  type Sorting,
} from '@/modules/overview/domain/sorting';
import { FILTER_STATES } from '@/modules/overview/domain/states';
import { useTypeNames } from '@/shared/type/useTypeNames';
import BracketIcon from '@/shared/ui/BracketIcon.vue';
import CombatHud, { type Target } from './CombatHud.vue';
import ColorTag from './ColorTag.vue';
import OverviewMarkup from './OverviewMarkup.vue';
import ShipTextToggle from './ShipTextToggle.vue';
import SpaceOverlay from './SpaceOverlay.vue';
import type { Groups } from './useGroups';
import { useModules } from './useModules';
import type { ShowAll } from './useShowAll';
import { useSpaceView } from './useSpaceView';

const props = defineProps<{
  profile: OverviewProfile;
  active: number;
  groups: Groups;
  showAll: ShowAll;
  /** 高度由外面定：列表和太空画面分掉剩下的高度 */
  fill: boolean;
}>();
const emit = defineEmits<{ activate: [index: number] }>();
const { t, te } = useI18n();
const language = useLanguageStore();
const names = useTypeNames();

const NUMERIC = new Set([
  'DISTANCE',
  'SIZE',
  'VELOCITY',
  'RADIALVELOCITY',
  'TRANSVERSALVELOCITY',
  'ANGULARVELOCITY',
]);

const CATEGORIES = Object.keys(SCENE_CATEGORIES) as SceneCategory[];
const scene = ref<SceneID>('relations');
/** 换类别时先看这一类的第一套 */
const category = computed({
  get: () =>
    CATEGORIES.find((item) => (SCENE_CATEGORIES[item] as readonly string[]).includes(scene.value))!,
  set: (next) => (scene.value = SCENE_CATEGORIES[next][0]),
});
/** 改过的状态和锁定，切到别的场景再回来还在 */
const scenes = ref(
  Object.fromEntries(SCENE_IDS.map((id) => [id, buildScene(id)])) as Record<SceneID, Scene>,
);
const current = computed(() => scenes.value[scene.value]);
const objects = computed<SampleObject[]>(() => current.value.objects);
const selectedID = ref<string | undefined>(current.value.selected);
const hoveredID = ref<string>();
const view = useSpaceView(useTemplateRef<HTMLElement>('spaceBox'), objects);
watch(scene, () => {
  selectedID.value = current.value.selected;
  hoveredID.value = undefined;
  view.reset();
});
const showHidden = ref(false);

const option = (key: OptionKey) => optionOn(props.profile, key);

/** 锁定了谁、谁在打你、谁在广播 */
const combat = computed(() => current.value.combat);
/** 当前目标：最后点过的那个锁定对象；新锁定的只在没有当前目标时才成为当前目标 */
const lastTarget = ref<string>();
const activeTarget = computed(() =>
  lastTarget.value && combat.value.locked.includes(lastTarget.value)
    ? lastTarget.value
    : combat.value.locked[0],
);
const { states: moduleStates, click: clickShipModule } = useModules(
  scene,
  computed(() => current.value.modules),
  computed(() => combat.value.locked),
  activeTarget,
);

function setLocked(id: string, on: boolean) {
  const { locked } = combat.value;
  if (locked.includes(id) === on) return;
  // 锁定别的目标时，当前目标不变
  lastTarget.value = activeTarget.value;
  current.value.combat.locked = on ? [...locked, id] : locked.filter((item) => item !== id);
}

/** 点对象：选中，锁定了的同时成为当前目标；Ctrl 锁定，Ctrl+Shift 解锁；有装备在等目标时直接锁定 */
function choose(id: string, event: MouseEvent) {
  const object = objects.value.find((item) => item.id === id);
  if (!object) return;
  if (event.ctrlKey || event.metaKey) {
    if (event.shiftKey || canLock(object)) setLocked(id, !event.shiftKey);
    return;
  }
  selectedID.value = id;
  if (combat.value.locked.includes(id)) lastTarget.value = id;
  else if (canLock(object) && moduleStates.value.some((state) => state.status === 'waiting'))
    setLocked(id, true);
}

/** 假想的锁定距离（米） */
const LOCK_RANGE = 35_000;
const RANGE_OPTION: Partial<Record<SampleObject['kind'], OptionKey>> = {
  ship: 'showCategoryInTargetRange_6',
  npc: 'showCategoryInTargetRange_11',
  drone: 'showCategoryInTargetRange_18',
};

const SHIP_TEXT_STORE = 'overview-ship-text';
const CAPSULE_GROUP = 29;
/** 客户端的 bracketsAlwaysShowShipText；默认和客户端一样是关 */
const shipText = ref(localStorage.getItem(SHIP_TEXT_STORE) === '1');
watch(shipText, (on) => localStorage.setItem(SHIP_TEXT_STORE, on ? '1' : '0'));
/** 指向或选中时总有文字；开了那个选项，其他驾驶员的舰船也一直有（玩家反馈太空舱除外） */
const hasText = (object: SampleObject) =>
  object.id === selectedID.value ||
  object.id === hoveredID.value ||
  (shipText.value && object.pilot !== undefined && object.groupID !== CAPSULE_GROUP);

const tab = computed(() => props.profile.tabs[props.active]);
const columns = computed(() => visibleColumns(props.profile, tab.value));
const list = computed(() => targetOf(props.profile, tab.value?.overview ?? null));
const space = computed(() => targetOf(props.profile, tab.value?.bracket ?? null));

const isHidden = (verdict: Verdict) => verdict === 'type' || verdict === 'state';
/** 搜索索引里没有未发布的类型（海盗、星门之类），名字另外存着；都没有时用组名代替 */
const typeName = (object: SampleObject) => {
  if (names.rowOf(object.typeID)) return names.nameOf(object.typeID);
  const extra = (sampleNames as Record<string, Record<string, string>>)[object.typeID];
  return (
    pickLocale(extra, language.getNameLang()) ||
    props.groups.groupName(object.groupID)
  );
};
const nameOf = (object: SampleObject) => displayName(object, typeName(object));

const rows = computed(() =>
  objects.value.map((object) => ({
    object,
    name: nameOf(object),
    type: typeName(object),
    listed: judgeTarget(object, list.value),
    inSpace: judgeTarget(object, space.value),
    ...(takesMark(props.profile, object.kind) && {
      flag: markOf(props.profile, 'flag', object.states),
      background: markOf(props.profile, 'background', object.states),
    }),
  })),
);
const broadcastRank = (row: { object: SampleObject }) =>
  Number(combat.value.broadcasting.includes(row.object.id));
const sorting = ref<Sorting>(DEFAULT_SORTING);
const listRows = computed(() => {
  const compare = compareRows(sorting.value, columns.value);
  return rows.value
    .filter((row) => showHidden.value || !isHidden(row.listed))
    .sort(
      (a, b) =>
        (option('overviewBroadcastsToTop') ? broadcastRank(b) - broadcastRank(a) : 0) ||
        compare(a, b),
    );
});
/** 近的画在远的上面 */
const spaceRows = computed(() =>
  rows.value
    .flatMap((row) => {
      const at = view.points.value.get(row.object.id);
      return at && !isHidden(row.inSpace) ? { ...row, at } : [];
    })
    .sort((a, b) => b.object.distance - a.object.distance),
);

/** 只取太空里有 bracket 的对象，顺序按给定的编号 */
const pick = (ids: readonly string[]) =>
  ids.flatMap((id) => {
    const row = spaceRows.value.find((item) => item.object.id === id);
    return row ? { id, ...row.at } : [];
  });
const inRange = computed(() =>
  option('showInTargetRange')
    ? spaceRows.value
        .filter(({ object }) => {
          const key = RANGE_OPTION[object.kind];
          return key !== undefined && option(key) && object.distance <= LOCK_RANGE;
        })
        .map((row) => ({ id: row.object.id, ...row.at }))
    : [],
);

/** 目标栏：锁定的都显示，和 bracket 有没有被过滤无关 */
const targets = computed<Target[]>(() =>
  combat.value.locked.flatMap((id) => {
    const row = rows.value.find((item) => item.object.id === id);
    if (!row) return [];
    const { object } = row;
    const type = typeName(object);
    const name = nameOf(object);
    return {
      object,
      at: view.points.value.get(id),
      name: object.corporation ? `${name} [${object.corporation}]` : name,
      type: name === type ? undefined : type,
      flag: row.flag,
      health: healthOf(object),
      modules: moduleStates.value.flatMap((state, index) =>
        isRunning(state) && state.target === id ? index : [],
      ),
    };
  }),
);

const columnName = (column: string) =>
  te(`overview.column.${column}`) ? t(`overview.column.${column}`) : column;

const speed = (value: number | undefined) =>
  value === undefined ? '-' : value.toLocaleString('en-US');

function cell(object: SampleObject, column: string): string {
  switch (column) {
    case 'DISTANCE':
      return formatDistance(object.distance);
    case 'NAME':
      return nameOf(object);
    case 'TYPE':
      return typeName(object);
    case 'TAG':
      return object.tag ?? '';
    case 'CORPORATION':
      return object.corporation ? `[${object.corporation}]` : '';
    case 'ALLIANCE':
      return object.alliance ? `[${object.alliance}]` : '';
    case 'SIZE':
      return object.size.toLocaleString('en-US');
    case 'VELOCITY':
      return speed(object.velocity);
    case 'RADIALVELOCITY':
      return speed(object.radial);
    case 'TRANSVERSALVELOCITY':
      return speed(object.transversal);
    case 'ANGULARVELOCITY':
      return angularVelocity(object)?.toFixed(2) ?? '-';
    default:
      return '';
  }
}

const stateName = (state: number) =>
  te(`overview.state.s${state}`) ? t(`overview.state.s${state}`) : `#${state}`;
const stateOptions = computed(() =>
  FILTER_STATES.map((state) => ({ value: state, label: stateName(state) })),
);
const selected = computed(() => objects.value.find((object) => object.id === selectedID.value));
function setStates(states: number[]) {
  if (selected.value) selected.value.states = states;
}
</script>

<style scoped>
.preview {
  display: grid;
  gap: var(--s4);
  min-width: 0;
}
.scenes {
  display: grid;
  gap: var(--s3);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
.help {
  margin-left: auto;
}
.notes {
  display: grid;
  gap: var(--s3);
  font-size: var(--t-sm);
}
.notes p {
  margin: 0;
}
/* 仿照游戏里的总览窗口 */
.window {
  min-width: 0;
  border: 1px solid #2a2d30;
  background: linear-gradient(160deg, #24272a, #121416 70%);
  color: #d6d6d6;
}
.title {
  padding: var(--s2) var(--s4);
  font-size: 12px;
}
.tabs {
  display: flex;
  flex-wrap: wrap;
  padding: 0 var(--s2);
}
.tabs button {
  padding: var(--s2) var(--s5);
  border: 0;
  border-bottom: 1px solid transparent;
  background: none;
  color: #d6d6d6;
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}
.tabs button.on {
  border-bottom-color: #d6d6d6;
}
.scroll {
  max-height: 420px;
  overflow: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  white-space: nowrap;
}
th {
  position: sticky;
  z-index: 2;
  top: 0;
  padding: 0;
  background: #1c1f21;
  color: #8f9396;
  font-weight: 400;
  text-align: left;
}
/* 整格都能点 */
th button {
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-height: 22px;
  padding: var(--s2) var(--s4);
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: inherit;
  cursor: pointer;
}
th button:hover {
  color: #d6d6d6;
}
th button:focus-visible {
  outline: 1px solid #d6d6d6;
  outline-offset: -1px;
}
.sort.down {
  transform: rotate(180deg);
}
.sort {
  display: inline-block;
  margin-left: var(--s2);
  border: 4px solid transparent;
  border-top-width: 0;
  border-bottom-color: #d6d6d6;
  vertical-align: 2px;
}
tbody tr {
  position: relative;
  height: 21px;
  cursor: pointer;
}
tbody tr:hover,
tbody tr.selected {
  background: rgb(80 130 150 / 25%);
}
td {
  padding: 0 var(--s4);
  text-shadow: 1px 1px 0 rgb(0 0 0 / 60%);
}
.num {
  text-align: right;
}
tr.hidden {
  opacity: 0.4;
}
/* 整行背景：铺在行上，文字在它上面 */
.fill {
  position: absolute;
  inset: 0;
}
.cell,
.icon {
  position: relative;
}
.icon {
  display: inline-block;
  width: 20px;
  height: 16px;
  vertical-align: middle;
}
.flag {
  position: absolute;
  top: 7px;
  left: 8px;
}
table.small {
  font-size: 11px;
}
table.small tbody tr {
  height: 19px;
}
.cell small {
  color: #8f9396;
}
.flag.small {
  top: 10px;
  left: 10px;
}
.switches {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s4);
}
code {
  color: var(--muted);
  font-size: var(--t-sm);
  overflow-wrap: anywhere;
}
.space {
  position: relative;
  height: 600px;
  overflow: hidden;
  border: 1px solid var(--line-soft);
  cursor: grab;
  user-select: none;
  /* 手指竖着划仍然滚动页面，横着划转动 */
  touch-action: pan-y;
  background:
    radial-gradient(60% 50% at 70% 20%, rgba(60, 90, 140, 0.35), transparent),
    radial-gradient(50% 60% at 15% 85%, rgba(110, 60, 90, 0.25), transparent), #020408;
}
.space.dragging,
.space.dragging .bracket {
  cursor: grabbing;
}
.reset {
  position: absolute;
  z-index: 3;
  bottom: 8px;
  left: 8px;
}
.bracket {
  position: absolute;
  width: 16px;
  height: 16px;
  margin: -8px 0 0 -8px;
  padding: 0;
  border: 0;
  background: none;
  color: #fff;
  font: inherit;
  font-size: 12px;
  line-height: 1.2;
  text-align: left;
  cursor: pointer;
}
.bracket .icon {
  display: block;
}
/* 指向或选中时外面有一圈，并且盖在其他 bracket 上面 */
.bracket:hover,
.bracket.selected {
  z-index: 1;
}
.bracket:hover::before,
.bracket.selected::before {
  content: '';
  position: absolute;
  inset: -5px;
  border: 1px solid rgb(255 255 255 / 45%);
  border-radius: 50%;
  background: rgb(255 255 255 / 12%);
}
.text {
  position: absolute;
  top: 0;
  left: 24px;
  width: max-content;
  max-width: 300px;
  text-shadow: 1px 1px 1px #000;
  pointer-events: none;
}
.sub {
  display: block;
}
.text.left {
  right: 24px;
  left: auto;
  text-align: right;
}
.states {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: var(--s2) var(--s4);
  font-size: var(--t-sm);
}
/* 占满一屏：没有滚动条，列表用滚轮滚动，和游戏里一样露出多少算多少 */
.stretch {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  min-height: 0;
}
.stretch .window {
  display: flex;
  flex: 2 1 0;
  flex-direction: column;
  min-height: 120px;
}
.stretch .scroll {
  flex: 1;
  min-height: 0;
  max-height: none;
  scrollbar-width: none;
}
.stretch .space {
  flex: 3 1 0;
  height: auto;
  min-height: 220px;
}
.hint.inside {
  padding: var(--s2) var(--s4);
}
.hint {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-sm);
}
</style>
