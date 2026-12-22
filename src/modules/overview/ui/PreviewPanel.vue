<template>
  <aside class="preview" :aria-label="$t('overview.preview.title')">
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

    <h3>{{ $t('overview.preview.list') }}</h3>
    <p v-if="list.kind === 'unknown'" class="hint">{{ $t('overview.preview.builtin') }}</p>
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th v-for="column in columns" :key="column">
              {{ te(`overview.column.${column}`) ? $t(`overview.column.${column}`) : column }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in listRows"
            :key="row.object.id"
            :class="{ hidden: isHidden(row.listed), selected: row.object.id === selectedID }"
            :title="isHidden(row.listed) ? $t(`overview.preview.why.${row.listed}`) : undefined"
            @click="selectedID = row.object.id"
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
                :style="{ background: row.background.color }"
              ></span>
              <span v-if="column === 'ICON'" class="icon" :class="`is-${row.object.shape}`">
                <BracketIcon :shape="row.object.shape" />
                <span
                  v-if="row.flag"
                  class="flag"
                  :class="{ 'overview-blink': row.flag.blink }"
                  :style="{ background: row.flag.color }"
                  :title="stateName(row.flag.state)"
                ></span>
              </span>
              <span v-else class="cell">{{ cell(row.object, column) }}</span>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="listRows.length === 0" class="hint">{{ $t('overview.preview.empty') }}</p>
    </div>
    <n-checkbox v-model:checked="showHidden">{{ $t('overview.preview.showHidden') }}</n-checkbox>

    <h3>{{ $t('overview.preview.space') }}</h3>
    <p v-if="space.kind === 'unknown'" class="hint">{{ $t('overview.preview.builtin') }}</p>
    <div class="space">
      <button
        v-for="row in spaceRows"
        :key="row.object.id"
        type="button"
        class="bracket"
        :class="[`is-${row.object.shape}`, { selected: row.object.id === selectedID }]"
        :style="{ left: `${row.object.x}%`, top: `${row.object.y}%` }"
        :aria-label="row.object.pilot ?? typeName(row.object)"
        @click="selectedID = row.object.id"
      >
        <span class="icon">
          <BracketIcon :shape="row.object.shape" />
          <span
            v-if="row.flag"
            class="flag"
            :class="{ 'overview-blink': row.flag.blink }"
            :style="{ background: row.flag.color }"
          ></span>
        </span>
        <span class="text" :class="{ left: row.object.x > 60 }">
          <OverviewMarkup v-if="row.object.pilot" :text="row.label" />
          <template v-else>{{ typeName(row.object) }}</template>
        </span>
      </button>
    </div>

    <div v-if="selected" class="states">
      <span>{{
        $t('overview.preview.statesOf', { name: selected.pilot ?? typeName(selected) })
      }}</span>
      <n-select
        :value="selected.states"
        :options="stateOptions"
        multiple
        filterable
        size="small"
        :aria-label="$t('overview.preview.statesOf', { name: selected.pilot ?? '' })"
        @update:value="setStates"
      />
    </div>
    <p class="hint">{{ $t('overview.preview.note') }}</p>
  </aside>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  formatDistance,
  judgeTarget,
  markOf,
  rgbToHex,
  SAMPLES,
  shipLabelMarkup,
  targetOf,
  visibleColumns,
  type SampleObject,
  type Verdict,
} from '@/modules/overview/domain/preview';
import type { OverviewProfile } from '@/modules/overview/domain/profile';
import { FILTER_STATES } from '@/modules/overview/domain/states';
import { useTypeNames } from '@/shared/type/useTypeNames';
import BracketIcon from './BracketIcon.vue';
import OverviewMarkup from './OverviewMarkup.vue';
import type { Groups } from './useGroups';

const props = defineProps<{ profile: OverviewProfile; active: number; groups: Groups }>();
const emit = defineEmits<{ activate: [index: number] }>();
const { t, te } = useI18n();
const names = useTypeNames();

const NUMERIC = new Set([
  'DISTANCE',
  'SIZE',
  'VELOCITY',
  'RADIALVELOCITY',
  'TRANSVERSALVELOCITY',
  'ANGULARVELOCITY',
]);

const objects = ref<SampleObject[]>(structuredClone([...SAMPLES]));
const selectedID = ref<string>();
const showHidden = ref(false);

const tab = computed(() => props.profile.tabs[props.active]);
const columns = computed(() => visibleColumns(props.profile, tab.value));
const list = computed(() => targetOf(props.profile, tab.value?.overview ?? null));
const space = computed(() => targetOf(props.profile, tab.value?.bracket ?? null));

const isHidden = (verdict: Verdict) => verdict === 'type' || verdict === 'state';
/** 搜索索引里没有的类型（未发布）用组名代替 */
const typeName = (object: SampleObject) =>
  names.rowOf(object.typeID) ? names.nameOf(object.typeID) : props.groups.groupName(object.groupID);

const rows = computed(() =>
  objects.value.map((object) => ({
    object,
    listed: judgeTarget(object, list.value),
    inSpace: judgeTarget(object, space.value),
    flag: markOf(props.profile, 'flag', object.states),
    background: markOf(props.profile, 'background', object.states),
    label: shipLabelMarkup(props.profile, object, typeName(object)),
  })),
);
const listRows = computed(() =>
  rows.value
    .filter((row) => showHidden.value || !isHidden(row.listed))
    .sort((a, b) => a.object.distance - b.object.distance),
);
const spaceRows = computed(() => rows.value.filter((row) => !isHidden(row.inSpace)));

const speed = (value: number | undefined) =>
  value === undefined ? '—' : value.toLocaleString('en-US');

function cell(object: SampleObject, column: string): string {
  switch (column) {
    case 'DISTANCE':
      return formatDistance(object.distance);
    case 'NAME':
      return object.pilot ?? typeName(object);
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
      return object.transversal === undefined
        ? '—'
        : (object.transversal / object.distance).toFixed(4);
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
h3 {
  margin: var(--s2) 0 0;
  font-size: var(--t-base);
}
.tabs {
  display: flex;
  flex-wrap: wrap;
  border-bottom: 1px solid var(--line);
}
.tabs button {
  padding: var(--s2) var(--s5);
  border: 0;
  border-bottom: 2px solid transparent;
  background: none;
  color: var(--text-soft);
  font: inherit;
  font-size: var(--t-sm);
  cursor: pointer;
}
.tabs button.on {
  border-bottom-color: var(--accent);
  background: var(--accent-soft);
}
.scroll {
  overflow-x: auto;
  background: #000;
  border: 1px solid var(--line-soft);
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--t-sm);
  white-space: nowrap;
}
th {
  padding: var(--s1) var(--s4);
  color: var(--muted);
  font-weight: 400;
  text-align: left;
  border-bottom: 1px solid var(--line-soft);
}
tr {
  position: relative;
  cursor: pointer;
}
td {
  padding: 1px var(--s4);
}
td.num {
  text-align: right;
}
tr.hidden {
  opacity: 0.4;
}
tr.selected {
  outline: 1px solid var(--accent);
  outline-offset: -1px;
}
/* 整行背景：铺在行上，文字在它上面 */
.fill {
  position: absolute;
  inset: 0;
  opacity: 0.45;
}
.cell,
.icon {
  position: relative;
}
.icon {
  display: inline-flex;
  color: #d8dee4;
}
.is-npc .icon,
.is-npc.icon {
  color: #e05048;
}
.is-wreck .icon,
.is-wreck.icon {
  color: #c8b26a;
}
.flag {
  position: absolute;
  right: -3px;
  bottom: -1px;
  width: 8px;
  height: 8px;
  border: 1px solid #000;
}
.space {
  position: relative;
  height: 400px;
  overflow: hidden;
  border: 1px solid var(--line-soft);
  background:
    radial-gradient(60% 50% at 70% 20%, rgba(60, 90, 140, 0.35), transparent),
    radial-gradient(50% 60% at 15% 85%, rgba(110, 60, 90, 0.25), transparent), #020408;
}
.bracket {
  position: absolute;
  width: 16px;
  height: 16px;
  padding: 0;
  border: 0;
  background: none;
  color: #d8dee4;
  font: inherit;
  font-size: 12px;
  line-height: 1.2;
  text-align: left;
  cursor: pointer;
}
.bracket.selected {
  outline: 1px solid var(--accent);
  outline-offset: 3px;
}
.text {
  position: absolute;
  top: 0;
  left: 24px;
  width: max-content;
  max-width: 260px;
}
.text.left {
  right: 24px;
  left: auto;
  text-align: right;
}
.states {
  display: grid;
  gap: var(--s2);
  font-size: var(--t-sm);
}
.hint {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-sm);
}
</style>
