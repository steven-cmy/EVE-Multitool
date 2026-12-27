<template>
  <!--
    列表模式，交互按 PyFa 的装配列表：
    - 点状态列：左键 在线 ↔ 开启，右键超载，Ctrl / 中键离线；Alt 作用于全部同型装备。
    - 右键打开菜单（分组的武器整组操作，按住 Alt 操作全部同型）；点空槽打开装备浏览器。
    - 双击：移除装备（Alt 时移除全部同型）。
    - 拖动：同类槽位之间交换，按住 Ctrl 拖到空槽为复制。
    - 键盘：Delete 移除焦点所在行的装备。
  -->
  <div class="fit-list" role="grid">
    <div class="fit-list-row is-header" role="row">
      <span class="fit-list-cell is-state" v-tip="t('fitting.list.stateHint')"></span>
      <span class="fit-list-cell is-name">{{ t('fitting.list.module') }}</span>
      <span class="fit-list-cell is-charge">{{ t('fitting.list.charge') }}</span>
      <span class="fit-list-cell is-num">{{ t('fitting.list.power') }}</span>
      <span class="fit-list-cell is-num">CPU</span>
      <span class="fit-list-cell is-num" v-tip="t('fitting.list.capHint')">{{
        t('fitting.list.cap')
      }}</span>
      <span class="fit-list-cell is-num is-range">{{ t('fitting.list.range') }}</span>
    </div>

    <template v-for="rack in racks" :key="rack.kind">
      <div class="fit-list-rack" role="row">
        <span>{{ rack.title }}</span>
        <span class="fit-list-count num">{{ rack.fitted }}/{{ rack.total }}</span>
      </div>
      <div
        v-for="slot in rack.slots"
        :key="slot.key"
        class="fit-list-row"
        role="row"
        tabindex="0"
        :class="[
          `is-${slot.state}`,
          {
            'is-invalid': slot.invalid,
            'is-over': slot.over,
            'is-drop': dropKey === slot.key,
          },
        ]"
        v-tip="slot.over ? overLabel : slot.invalid ? invalidLabel : undefined"
        :data-slot-kind="rack.kind"
        :data-slot-index="slot.index"
        :draggable="Boolean(slot.item)"
        @click="slot.item || emit('browse', rack.kind, slot.index)"
        @keydown.delete.prevent="
          slot.item && emit('remove', [{ kind: rack.kind, index: slot.index }], false)
        "
        @dblclick="onRowDblclick($event, rack.kind, slot.index, Boolean(slot.item))"
        @contextmenu.prevent="emit('menu', rack.kind, slot.index, $event)"
        @dragstart="onDragStart($event, rack.kind, slot.index, slot.item?.type_id)"
        @dragend="onDragEnd"
        @dragover.prevent="dropKey = slot.key"
        @dragleave="dropKey === slot.key && (dropKey = undefined)"
        @drop.prevent="onDrop($event, rack.kind, slot.index)"
      >
        <span
          class="fit-list-cell is-state"
          v-tip="slot.stateLabel"
          @click.stop="onStateClick($event, rack.kind, slot.index)"
          @mousedown.middle.prevent
          @auxclick.stop.prevent="onStateAux($event, rack.kind, slot.index)"
          @contextmenu.stop.prevent="onStateRight($event, rack.kind, slot.index)"
          @dblclick.stop
        >
          <i
            v-if="slot.item && rack.kind !== 'subsystem'"
            class="fit-list-dot"
            aria-hidden="true"
          ></i>
        </span>
        <span class="fit-list-cell is-name">
          <img
            v-if="slot.item"
            class="fit-list-icon"
            :src="iconUrl(slot.item.type_id)"
            alt=""
            draggable="false"
          />
          <i v-if="slot.group" class="fit-list-group num">{{ slot.group }}</i>
          <span class="fit-list-text">{{ slot.name }}</span>
          <span
            v-if="heatLoss?.[slot.key]"
            class="fit-list-heat num"
            v-tip="heatLoss[slot.key]!.title"
            >{{ heatLoss[slot.key]!.text }}</span
          >
        </span>
        <span class="fit-list-cell is-charge">
          <template v-if="slot.item?.charge">
            <img
              class="fit-list-icon"
              :src="iconUrl(slot.item.charge.type_id)"
              alt=""
              draggable="false"
            />
            <span class="fit-list-text">{{ slot.chargeName }}</span>
          </template>
        </span>
        <span class="fit-list-cell is-num num">{{ slot.power }}</span>
        <span class="fit-list-cell is-num num">{{ slot.cpu }}</span>
        <span class="fit-list-cell is-num num">{{ slot.cap }}</span>
        <span class="fit-list-cell is-num is-range num" v-tip="slot.range">{{ slot.range }}</span>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Fit, State } from '@eveshipfit/dogma-engine';
import { getImageUrl } from '@/core/images';
import { itemAt, slotIndexes, type RackKind } from '@/modules/fitting/domain/model';
import type { ModuleColumns } from '@/modules/fitting/domain/engine/moduleColumns';
import type { SlotDropPayload } from '@/modules/fitting/ui/SlotRing.vue';
import { groupOf } from '@/modules/fitting/domain/weaponGroups';
import type { HeatLoss } from '@/modules/fitting/ui/useFitHeat';
import { endFitDrag, startFitDrag } from './dragState';

type SlotRef = { kind: RackKind; index: number };

const props = defineProps<{
  fit: Fit;
  counts: Record<RackKind, number>;
  /** 装着装备但船上没有的槽位（键 `${kind}-${index}`） */
  over?: Set<string>;
  overLabel?: string;
  names: Map<number, string>;
  titles: Record<RackKind, string>;
  emptyLabels: Record<RackKind, string>;
  stateLabels: Record<State, string>;
  invalid?: Set<string>;
  invalidLabel?: string;
  /** 超载装备比优化后的顺序早烧毁多少（键 `${kind}-${index}`） */
  heatLoss?: Record<string, HeatLoss>;
  modules?: Record<string, ModuleColumns>;
}>();

const emit = defineEmits<{
  state: [kind: RackKind, index: number, click: 'left' | 'right' | 'ctrl', alt: boolean];
  remove: [slots: SlotRef[], alt: boolean];
  browse: [kind: RackKind, index: number];
  menu: [kind: RackKind, index: number, event: MouseEvent];
  drop: [kind: RackKind, index: number, payload: SlotDropPayload];
}>();

const { t, locale } = useI18n();
const dropKey = ref<string>();
const ORDER: RackKind[] = ['high', 'medium', 'low', 'rig', 'subsystem', 'service'];

const iconUrl = (typeID: number): string => {
  try {
    return getImageUrl({ id: typeID, category: 'types', variation: 'icon', size: 32 });
  } catch {
    return '';
  }
};

const number = (value: number, digits: number) =>
  value.toLocaleString(locale.value, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
/** 射程：1 万米以上用 km */
const distance = (meters: number) =>
  meters >= 10000 ? `${number(meters / 1000, 1)} km` : `${number(meters, 0)} m`;

const racks = computed(() =>
  ORDER.map((kind) => {
    const slots = slotIndexes(kind, props.counts[kind], props.over).map((index) => {
      const item = itemAt(props.fit, kind, index);
      const key = `${kind}-${index}`;
      const columns = item ? props.modules?.[key] : undefined;
      return {
        index,
        key,
        item,
        group: groupOf(item),
        name: item
          ? (props.names.get(item.type_id) ?? String(item.type_id))
          : props.emptyLabels[kind],
        chargeName: item?.charge
          ? (props.names.get(item.charge.type_id) ?? String(item.charge.type_id))
          : '',
        state: item?.state ?? 'empty',
        stateLabel: item ? props.stateLabels[item.state] : '',
        over: props.over?.has(key) ?? false,
        invalid: Boolean(item) && (props.invalid?.has(key) ?? false),
        power: columns?.power ? number(columns.power, 1) : '',
        cpu: columns?.cpu ? number(columns.cpu, 1) : '',
        cap: columns?.capPerSecond ? `−${number(columns.capPerSecond, 2)}` : '',
        range: columns?.range
          ? `${distance(columns.range)}${columns.falloff >= 5 ? ` + ${distance(columns.falloff)}` : ''}`
          : columns?.falloff && columns.falloff >= 5
            ? `+ ${distance(columns.falloff)}`
            : '',
      };
    });
    return {
      kind,
      title: props.titles[kind],
      slots,
      fitted: slots.filter((slot) => slot.item).length,
      total: props.counts[kind],
    };
  }).filter((rack) => rack.slots.length > 0),
);

const onRowDblclick = (event: MouseEvent, kind: RackKind, index: number, fitted: boolean) => {
  if (fitted && !event.ctrlKey && !event.metaKey) {
    emit('remove', [{ kind, index }], event.altKey);
  }
};

const onStateClick = (event: MouseEvent, kind: RackKind, index: number) => {
  emit('state', kind, index, event.ctrlKey || event.metaKey ? 'ctrl' : 'left', event.altKey);
};

const onStateAux = (event: MouseEvent, kind: RackKind, index: number) => {
  // 中键 = 离线；右键由 contextmenu 处理
  if (event.button === 1) {
    emit('state', kind, index, 'ctrl', event.altKey);
  }
};

const onStateRight = (event: MouseEvent, kind: RackKind, index: number) => {
  emit('state', kind, index, 'right', event.altKey);
};

const onDragStart = (event: DragEvent, kind: RackKind, index: number, typeID?: number) => {
  if (typeID === undefined) {
    event.preventDefault();
    return;
  }
  const payload: SlotDropPayload = {
    kind: 'slot',
    typeID,
    slotKind: kind,
    fromKind: kind,
    fromIndex: index,
  };
  startFitDrag({ source: 'ring', typeID, fromKind: kind, fromIndex: index });
  event.dataTransfer?.setData('application/x-eve-fit', JSON.stringify(payload));
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'copyMove';
  }
};

const onDragEnd = () => {
  dropKey.value = undefined;
  endFitDrag();
};

const onDrop = (event: DragEvent, kind: RackKind, index: number) => {
  dropKey.value = undefined;
  endFitDrag();
  const raw = event.dataTransfer?.getData('application/x-eve-fit');
  if (!raw) {
    return;
  }
  try {
    const payload = JSON.parse(raw) as SlotDropPayload;
    // 只能落在同类槽位上
    if (payload.slotKind && payload.slotKind !== kind) {
      return;
    }
    if (payload.kind === 'slot' && payload.fromKind !== kind) {
      return;
    }
    emit('drop', kind, index, { ...payload, copy: payload.kind === 'slot' && event.ctrlKey });
  } catch {
    // 忽略非本应用的拖放数据
  }
};
</script>

<style scoped>
/* 行高 = 文字行高，图标和文字一样高（PyFa 的紧凑表格） */
.fit-list {
  --row-h: 20px;
  container: fit-list / inline-size;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  border: 1px solid var(--line-soft);
  background: var(--panel-inset);
  font-size: var(--t-sm);
  line-height: var(--row-h);
  outline: none;
  user-select: none;
}

.fit-list:focus-visible {
  outline: 1px solid var(--line-strong);
  outline-offset: -1px;
}

.fit-list-row {
  display: grid;
  grid-template-columns:
    18px minmax(0, 1.6fr) minmax(0, 1.2fr) 52px 52px 56px
    minmax(136px, 0.8fr);
  align-items: center;
  gap: 6px;
  min-height: var(--row-h);
  padding: 0 6px;
  color: var(--text-soft);
  cursor: default;
}

/* 窄时一行放不下七列：弹药和射程放到第二行，把宽度留给装备名 */
@container fit-list (max-width: 600px) {
  .fit-list-row {
    flex: none;
    grid-template:
      'state name power cpu cap' minmax(var(--row-h), auto)
      'state charge range range range' auto
      / 18px minmax(0, 1fr) 44px 44px 52px;
    row-gap: 0;
  }

  .fit-list-cell.is-state {
    grid-area: state;
    align-self: start;
  }

  .fit-list-cell.is-name {
    grid-area: name;
  }

  .fit-list-cell.is-charge {
    grid-area: charge;
  }

  .fit-list-cell.is-range {
    grid-area: range;
  }
}

.fit-list-row:not(.is-header):hover {
  background: var(--row-hover);
}

.fit-list-row.is-header {
  position: sticky;
  top: 0;
  z-index: 1;
  border-bottom: 1px solid var(--line-soft);
  background: var(--panel-sub);
  color: var(--muted);
  font-size: var(--t-xs);
}

.fit-list-rack {
  display: flex;
  justify-content: space-between;
  padding: 0 6px;
  border-top: 1px solid var(--line-soft);
  color: var(--text);
  font-weight: 600;
  line-height: var(--row-h);
}

.fit-list-count {
  color: var(--muted);
  font-weight: 400;
}

.fit-list-group {
  flex: none;
  min-width: 14px;
  height: 14px;
  border: 1px solid var(--line-strong);
  border-radius: 50%;
  font-size: 10px;
  font-style: normal;
  line-height: 12px;
  text-align: center;
}

/* 船上没有的槽位里的装备：和圆环一样染成暗红 */
.fit-list-row.is-over .is-name .fit-list-icon {
  opacity: 0.8;
  filter: grayscale(1) brightness(0.5) sepia(1) hue-rotate(-45deg) saturate(6);
}

.fit-list-row.is-over .is-name .fit-list-text {
  color: #d0695f;
}

.fit-list-row.is-invalid,
.fit-list-row.is-invalid:hover {
  background: rgba(150, 40, 30, 0.35);
}

.fit-list-row.is-drop {
  outline: 1px dashed var(--line-strong);
  outline-offset: -1px;
}

.fit-list-row.is-empty {
  color: var(--dim);
}

.fit-list-row.is-offline .fit-list-cell.is-name {
  color: var(--state-offline);
}

.fit-list-cell {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}

.fit-list-cell.is-num {
  justify-content: flex-end;
  color: var(--muted);
}

.fit-list-cell.is-state {
  justify-content: center;
  height: var(--row-h);
  cursor: pointer;
}

.fit-list-row.is-header .fit-list-cell.is-state {
  cursor: default;
}

.fit-list-text {
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 超载装备比优化后的顺序早烧毁的百分比 */
.fit-list-heat {
  flex: none;
  color: var(--warn);
}

/* 图标和文字一样高：边长取一个字的高度 */
.fit-list-icon {
  flex: none;
  width: 1.25em;
  height: 1.25em;
}

/* 状态点：离线灰、在线白、开启绿、超载红 */
.fit-list-dot {
  width: 9px;
  height: 9px;
  border: 1px solid var(--state-offline);
  border-radius: 50%;
  background: transparent;
}

.fit-list-row.is-online .fit-list-dot {
  border-color: var(--state-online, #e4edf3);
  background: var(--state-online, #e4edf3);
}

.fit-list-row.is-active .fit-list-dot {
  border-color: var(--state-active);
  background: var(--state-active);
}

.fit-list-row.is-overload .fit-list-dot {
  border-color: var(--state-overload);
  background: var(--state-overload);
}
</style>
