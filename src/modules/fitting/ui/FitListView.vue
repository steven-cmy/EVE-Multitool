<template>
  <!--
    列表模式，交互按 PyFa 的装配列表：
    - 点状态列：左键 在线 ↔ 开启，右键超载，Ctrl / 中键离线；Alt 作用于全部同型装备。
    - 点其它列：选择（Ctrl 增减、Shift 连选）；右键打开菜单。
    - 双击：移除装备（Alt 时移除全部同型）；双击空槽打开装备浏览器。
    - 拖动：同类槽位之间交换，按住 Ctrl 拖到空槽为复制。
    - 键盘：Esc 取消选择，Ctrl+A 全选，Delete 移除选中的装备。
  -->
  <div
    ref="root"
    class="fit-list"
    tabindex="0"
    role="grid"
    :aria-multiselectable="true"
    @keydown="onKeydown"
  >
    <div class="fit-list-row is-header" role="row">
      <span class="fit-list-cell is-state" :title="t('fitting.list.stateHint')"></span>
      <span class="fit-list-cell is-name">{{ t('fitting.list.module') }}</span>
      <span class="fit-list-cell is-charge">{{ t('fitting.list.charge') }}</span>
      <span class="fit-list-cell is-num">{{ t('fitting.list.power') }}</span>
      <span class="fit-list-cell is-num">CPU</span>
      <span class="fit-list-cell is-num" :title="t('fitting.list.capHint')">{{
        t('fitting.list.cap')
      }}</span>
      <span class="fit-list-cell is-num is-range">{{ t('fitting.list.range') }}</span>
    </div>

    <template v-for="rack in racks" :key="rack.kind">
      <div class="fit-list-rack" role="row">
        <span>{{ rack.title }}</span>
        <span class="fit-list-count num">{{ rack.fitted }}/{{ rack.slots.length }}</span>
      </div>
      <div
        v-for="slot in rack.slots"
        :key="slot.key"
        class="fit-list-row"
        role="row"
        :aria-selected="slot.selected"
        :class="[
          `is-${slot.state}`,
          {
            'is-selected': slot.selected,
            'is-invalid': slot.invalid,
            'is-drop': dropKey === slot.key,
          },
        ]"
        :title="slot.invalid ? invalidLabel : undefined"
        :data-slot-kind="rack.kind"
        :data-slot-index="slot.index"
        :draggable="Boolean(slot.item)"
        @click="onRowClick($event, rack.kind, slot.index)"
        @dblclick="onRowDblclick($event, rack.kind, slot.index, Boolean(slot.item))"
        @contextmenu.prevent="onRowMenu($event, rack.kind, slot.index)"
        @dragstart="onDragStart($event, rack.kind, slot.index, slot.item?.type_id)"
        @dragend="onDragEnd"
        @dragover.prevent="dropKey = slot.key"
        @dragleave="dropKey === slot.key && (dropKey = undefined)"
        @drop.prevent="onDrop($event, rack.kind, slot.index)"
      >
        <span
          class="fit-list-cell is-state"
          :title="slot.stateLabel"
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
          <span class="fit-list-text">{{ slot.name }}</span>
          <span v-if="heatLoss?.[slot.key]" class="fit-list-heat num" :title="heatLoss[slot.key]!.title">{{
            heatLoss[slot.key]!.text
          }}</span>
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
        <span class="fit-list-cell is-num is-range num" :title="slot.range">{{ slot.range }}</span>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Fit, State } from '@eveshipfit/dogma-engine';
import { getImageUrl } from '@/core/images';
import { itemAt, type RackKind } from '@/modules/fitting/domain/model';
import type { ModuleColumns } from '@/modules/fitting/domain/engine/moduleColumns';
import type { SlotDropPayload } from '@/modules/fitting/ui/SlotRing.vue';
import type { HeatLoss } from '@/modules/fitting/ui/useFitHeat';
import { endFitDrag, startFitDrag } from './dragState';

type SlotRef = { kind: RackKind; index: number };

const props = defineProps<{
  fit: Fit;
  counts: Record<RackKind, number>;
  names: Map<number, string>;
  titles: Record<RackKind, string>;
  emptyLabels: Record<RackKind, string>;
  stateLabels: Record<State, string>;
  selected: SlotRef[];
  invalid?: Set<string>;
  invalidLabel?: string;
  /** 超载装备比优化后的顺序早烧毁多少（键 `${kind}-${index}`） */
  heatLoss?: Record<string, HeatLoss>;
  modules?: Record<string, ModuleColumns>;
}>();

const emit = defineEmits<{
  state: [kind: RackKind, index: number, click: 'left' | 'right' | 'ctrl', alt: boolean];
  select: [slots: SlotRef[]];
  remove: [slots: SlotRef[], alt: boolean];
  browse: [kind: RackKind, index: number];
  menu: [kind: RackKind, index: number, event: MouseEvent];
  drop: [kind: RackKind, index: number, payload: SlotDropPayload];
}>();

const { t, locale } = useI18n();
const root = ref<HTMLElement>();
const dropKey = ref<string>();
/** Shift 连选的起点 */
const anchor = ref<SlotRef>();

const ORDER: RackKind[] = ['high', 'medium', 'low', 'rig', 'subsystem', 'service'];

const iconUrl = (typeID: number): string => {
  try {
    return getImageUrl({ id: typeID, category: 'types', variation: 'icon', size: 32 });
  } catch {
    return '';
  }
};

const keyOf = (slot: SlotRef) => `${slot.kind}-${slot.index}`;
const selectedSet = computed(() => new Set(props.selected.map(keyOf)));

const number = (value: number, digits: number) =>
  value.toLocaleString(locale.value, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
/** 射程：1 万米以上用 km */
const distance = (meters: number) =>
  meters >= 10000 ? `${number(meters / 1000, 1)} km` : `${number(meters, 0)} m`;

const racks = computed(() =>
  ORDER.filter((kind) => props.counts[kind] > 0).map((kind) => {
    const slots = Array.from({ length: props.counts[kind] }, (_, index) => {
      const item = itemAt(props.fit, kind, index);
      const key = `${kind}-${index}`;
      const columns = item ? props.modules?.[key] : undefined;
      return {
        index,
        key,
        item,
        name: item
          ? (props.names.get(item.type_id) ?? String(item.type_id))
          : props.emptyLabels[kind],
        chargeName: item?.charge
          ? (props.names.get(item.charge.type_id) ?? String(item.charge.type_id))
          : '',
        state: item?.state ?? 'empty',
        stateLabel: item ? props.stateLabels[item.state] : '',
        selected: selectedSet.value.has(key),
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
    };
  }),
);

/** 所有槽位按显示顺序排成一列（Shift 连选用） */
const flat = computed<SlotRef[]>(() =>
  racks.value.flatMap((rack) => rack.slots.map((slot) => ({ kind: rack.kind, index: slot.index }))),
);

const onRowClick = (event: MouseEvent, kind: RackKind, index: number) => {
  root.value?.focus({ preventScroll: true });
  const slot = { kind, index };
  if (event.shiftKey && anchor.value) {
    const from = flat.value.findIndex((entry) => keyOf(entry) === keyOf(anchor.value!));
    const to = flat.value.findIndex((entry) => keyOf(entry) === keyOf(slot));
    if (from >= 0 && to >= 0) {
      const [start, end] = from < to ? [from, to] : [to, from];
      emit('select', flat.value.slice(start, end + 1));
      return;
    }
  }
  anchor.value = slot;
  if (event.ctrlKey || event.metaKey) {
    const key = keyOf(slot);
    emit(
      'select',
      selectedSet.value.has(key)
        ? props.selected.filter((entry) => keyOf(entry) !== key)
        : [...props.selected, slot],
    );
    return;
  }
  emit('select', [slot]);
};

const onRowDblclick = (event: MouseEvent, kind: RackKind, index: number, fitted: boolean) => {
  if (event.ctrlKey || event.metaKey) {
    return;
  }
  if (fitted) {
    emit('remove', [{ kind, index }], event.altKey);
  } else {
    emit('browse', kind, index);
  }
};

const onRowMenu = (event: MouseEvent, kind: RackKind, index: number) => {
  // 右键没选中的行：先只选中这一行（和 PyFa 一样）
  if (!selectedSet.value.has(`${kind}-${index}`)) {
    anchor.value = { kind, index };
    emit('select', [{ kind, index }]);
  }
  emit('menu', kind, index, event);
};

const onStateClick = (event: MouseEvent, kind: RackKind, index: number) => {
  root.value?.focus({ preventScroll: true });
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

const onKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    emit('select', []);
  } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
    event.preventDefault();
    emit(
      'select',
      flat.value.filter((slot) => itemAt(props.fit, slot.kind, slot.index)),
    );
  } else if (event.key === 'Delete' && props.selected.length > 0) {
    event.preventDefault();
    emit('remove', props.selected, false);
  }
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

.fit-list-row.is-selected,
.fit-list-row.is-selected:hover {
  background: var(--row-selected, rgba(215, 163, 74, 0.18));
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
