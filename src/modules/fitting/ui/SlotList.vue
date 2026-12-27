<template>
  <div class="slot-list">
    <section v-for="rack in racks" :key="rack.kind" class="slot-rack">
      <h3>
        {{ rack.title }} <span class="slot-rack-count">{{ rack.fitted }}/{{ rack.total }}</span>
      </h3>
      <button
        v-for="slot in rack.slots"
        :key="`${rack.kind}-${slot.index}`"
        type="button"
        class="slot-row"
        :class="[
          `is-${slot.item ? slot.item.state : 'empty'}`,
          { 'is-invalid': slot.invalid, 'is-over': slot.over },
        ]"
        v-tip="slot.over ? overLabel : slot.invalid ? invalidLabel : undefined"
        @click="emit('select', rack.kind, slot.index, $event)"
      >
        <span class="slot-box">
          <img
            v-if="slot.item"
            :src="iconUrl(slot.item.type_id)"
            alt=""
            loading="lazy"
            draggable="false"
          />
          <span v-else aria-hidden="true">＋</span>
        </span>
        <span class="slot-text">
          <span class="slot-name">{{ slot.name }}</span>
          <span v-if="slot.item?.charge" class="slot-charge">
            {{ names.get(slot.item.charge.type_id) ?? slot.item.charge.type_id }}
          </span>
        </span>
        <span v-if="slot.invalid" class="slot-warn" aria-hidden="true">!</span>
        <span
          v-if="heatLoss?.[`${rack.kind}-${slot.index}`]"
          class="slot-heat num"
          v-tip="heatLoss[`${rack.kind}-${slot.index}`]!.title"
          >{{ heatLoss[`${rack.kind}-${slot.index}`]!.text }}</span
        >
        <span v-if="slot.item" class="slot-state">{{ stateLabels[slot.item.state] }}</span>
      </button>
    </section>
  </div>
</template>

<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import { computed } from 'vue';
import type { Fit, State } from '@eveshipfit/dogma-engine';
import { getImageUrl } from '@/core/images';
import type { HeatLoss } from '@/modules/fitting/ui/useFitHeat';
import { itemAt, slotIndexes, type RackKind } from '@/modules/fitting/domain/model';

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
}>();

const emit = defineEmits<{
  select: [kind: RackKind, index: number, event: MouseEvent];
}>();

const ORDER: RackKind[] = ['high', 'medium', 'low', 'rig', 'subsystem', 'service'];

const iconUrl = (typeID: number): string => {
  try {
    return getImageUrl({ id: typeID, category: 'types', variation: 'icon', size: 64 });
  } catch {
    return '';
  }
};

const racks = computed(() =>
  ORDER.map((kind) => {
    const slots = slotIndexes(kind, props.counts[kind], props.over).map((index) => {
      const item = itemAt(props.fit, kind, index);
      return {
        index,
        item,
        over: props.over?.has(`${kind}-${index}`) ?? false,
        invalid: Boolean(item) && (props.invalid?.has(`${kind}-${index}`) ?? false),
        name: item
          ? (props.names.get(item.type_id) ?? String(item.type_id))
          : props.emptyLabels[kind],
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
</script>

<style scoped>
.slot-list {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
}

.slot-rack h3 {
  margin: 0 0 var(--s2);
  color: var(--muted);
  font-size: var(--t-sm);
  font-weight: 500;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.slot-rack-count {
  color: var(--dim);
}

.slot-row {
  display: flex;
  align-items: center;
  gap: var(--s4);
  width: 100%;
  min-height: 44px;
  padding: 4px var(--s4);
  border: 0;
  border-left: 3px solid var(--line-strong);
  background: var(--panel-sub);
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.slot-row + .slot-row {
  margin-top: 2px;
}

.slot-row.is-empty {
  border-left-color: var(--line);
  color: var(--muted);
}

.slot-row.is-offline {
  border-left-color: #4c5760;
  color: var(--muted);
}

.slot-row.is-online {
  border-left-color: #e4edf3;
}

.slot-row.is-active {
  border-left-color: #61d17b;
}

.slot-row.is-overload {
  border-left-color: #ee5a4f;
}

/* 船上没有的槽位里的装备：和圆环一样染成暗红 */
.slot-row.is-over {
  border-left-color: #8a2a22;
}

.slot-row.is-over .slot-box img {
  opacity: 0.8;
  filter: grayscale(1) brightness(0.5) sepia(1) hue-rotate(-45deg) saturate(6);
}

.slot-row.is-over .slot-name {
  color: #d0695f;
}

.slot-row.is-invalid {
  border-left-color: var(--state-invalid);
  background: rgba(70, 28, 10, 0.55);
}

.slot-row.is-invalid .slot-box img {
  opacity: 0.55;
  filter: grayscale(0.7);
}

.slot-warn {
  display: grid;
  flex: none;
  place-items: center;
  width: 16px;
  height: 16px;
  border-radius: 3px;
  background: var(--state-invalid);
  color: #fff;
  font-size: var(--t-xs);
  font-weight: 700;
}

.slot-box {
  display: grid;
  flex: none;
  place-items: center;
  width: 34px;
  height: 34px;
  border: 1px solid var(--line);
  background: var(--panel-inset);
  color: var(--dim);
}

.slot-box img {
  width: 30px;
  height: 30px;
}

.slot-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.slot-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--t-md);
}

.slot-charge {
  overflow: hidden;
  color: var(--muted);
  font-size: var(--t-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.slot-state {
  color: var(--muted);
  font-size: var(--t-xs);
}

.slot-heat {
  flex: none;
  color: var(--warn);
  font-size: var(--t-xs);
}
</style>
