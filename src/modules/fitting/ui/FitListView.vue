<template>
  <div class="fit-list">
    <section v-for="rack in racks" :key="rack.kind" class="fit-list-rack">
      <header class="fit-list-head">
        <span>{{ rack.title }}</span>
        <span class="fit-list-count num">{{ rack.fitted }}/{{ rack.slots.length }}</span>
      </header>
      <button
        v-for="slot in rack.slots"
        :key="`${rack.kind}-${slot.index}`"
        type="button"
        class="fit-list-row"
        :class="[`is-${slot.state}`, { 'is-selected': slot.selected }]"
        @click="emit('activate', rack.kind, slot.index, $event)"
        @dblclick="emit('inspect', rack.kind, slot.index)"
        @contextmenu.prevent="emit('menu', rack.kind, slot.index, $event)"
        @dragover.prevent
        @drop.prevent="onDrop($event, rack.kind, slot.index)"
      >
        <span class="fit-list-slot">{{ slot.label }}</span>
        <span class="fit-list-icon">
          <img v-if="slot.item" :src="iconUrl(slot.item.type_id)" alt="" />
          <span v-else class="fit-list-empty-glyph">＋</span>
        </span>
        <span class="fit-list-name">
          {{ slot.name }}
          <small v-if="slot.item?.charge" class="fit-list-charge">
            {{ slot.chargeName }}
          </small>
        </span>
        <span class="fit-list-state">{{ slot.stateLabel }}</span>
      </button>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { Fit, State } from '@eveshipfit/dogma-engine';
import { getImageUrl } from '@/core/images';
import { itemAt, type RackKind } from '@/modules/fitting/domain/model';

const props = defineProps<{
  fit: Fit;
  counts: Record<RackKind, number>;
  names: Map<number, string>;
  titles: Record<RackKind, string>;
  emptyLabels: Record<RackKind, string>;
  stateLabels: Record<State, string>;
  selected: { kind: RackKind; index: number }[];
}>();

const emit = defineEmits<{
  activate: [kind: RackKind, index: number, event: MouseEvent];
  inspect: [kind: RackKind, index: number];
  menu: [kind: RackKind, index: number, event: MouseEvent];
  drop: [kind: RackKind, index: number, payload: unknown];
}>();

const onDrop = (event: DragEvent, kind: RackKind, index: number) => {
  const raw = event.dataTransfer?.getData('application/x-eve-fit');
  if (!raw) {
    return;
  }
  try {
    emit('drop', kind, index, JSON.parse(raw));
  } catch {
    // 忽略非本应用的拖放数据
  }
};

const ORDER: RackKind[] = ['high', 'medium', 'low', 'rig', 'subsystem'];

const iconUrl = (typeID: number): string => {
  try {
    return getImageUrl({ id: typeID, category: 'types', variation: 'icon', size: 32 });
  } catch {
    return '';
  }
};

const selectedSet = computed(
  () => new Set(props.selected.map((slot) => `${slot.kind}-${slot.index}`)),
);

const racks = computed(() =>
  ORDER.filter((kind) => props.counts[kind] > 0).map((kind) => {
    const slots = Array.from({ length: props.counts[kind] }, (_, index) => {
      const item = itemAt(props.fit, kind, index);
      return {
        index,
        item,
        label: `${props.titles[kind]} ${index + 1}`,
        name: item ? (props.names.get(item.type_id) ?? String(item.type_id)) : props.emptyLabels[kind],
        chargeName: item?.charge
          ? (props.names.get(item.charge.type_id) ?? String(item.charge.type_id))
          : '',
        state: item?.state ?? 'empty',
        stateLabel: item ? props.stateLabels[item.state] : '',
        selected: selectedSet.value.has(`${kind}-${index}`),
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
</script>

<style scoped>
.fit-list {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-height: 0;
  overflow-y: auto;
}

.fit-list-rack {
  border: 1px solid var(--line-soft);
  background: var(--panel-inset);
}

.fit-list-head {
  display: flex;
  justify-content: space-between;
  padding: 4px 8px;
  color: var(--muted);
  font-size: var(--t-sm);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  border-bottom: 1px solid var(--line-soft);
}

.fit-list-row {
  display: grid;
  grid-template-columns: 92px 34px minmax(0, 1fr) 72px;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 3px 8px;
  border: 0;
  border-bottom: 1px solid var(--line-soft);
  background: transparent;
  color: var(--text-soft);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.fit-list-row:hover {
  background: var(--row-hover);
}

.fit-list-row.is-selected {
  outline: 1px solid var(--fw-amber, #d7a34a);
  outline-offset: -1px;
}

.fit-list-row.is-active {
  color: var(--state-active);
}

.fit-list-row.is-overload {
  color: var(--state-overload);
}

.fit-list-row.is-offline {
  color: var(--state-offline);
}

.fit-list-slot {
  color: var(--muted);
  font-size: var(--t-xs);
}

.fit-list-icon img {
  width: 28px;
  height: 28px;
}

.fit-list-empty-glyph {
  color: var(--dim);
}

.fit-list-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fit-list-charge {
  margin-left: 6px;
  color: var(--muted);
}

.fit-list-state {
  color: var(--muted);
  font-size: var(--t-xs);
  text-align: right;
}
</style>
