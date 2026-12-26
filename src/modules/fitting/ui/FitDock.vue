<template>
  <div class="dock">
    <section
      v-for="section in sections"
      :key="section.key"
      class="dock-section"
      :data-bay="section.key"
    >
      <button
        v-if="!only"
        type="button"
        class="dock-head"
        :aria-expanded="open[section.key]"
        @click="toggle(section.key)"
      >
        <span class="dock-caret" :class="{ 'is-open': open[section.key] }">▸</span>
        <span class="dock-title">{{ section.title }}</span>
        <span class="dock-summary num">{{ section.summary }}</span>
      </button>

      <div v-show="only === section.key || open[section.key]" class="dock-body">
        <div
          v-for="row in section.rows"
          :key="row.key"
          class="dock-row"
          :class="{ 'is-mutated': row.mutated }"
        >
          <!-- 只有图标和名字能拖，数量框里仍可以用鼠标选字 -->
          <span
            class="dock-grab"
            :draggable="draggable"
            v-tip="draggable ? i18n.t('fitting.window.drag.handle') : undefined"
            @dragstart.stop="onDragStart($event, row.stack)"
          >
            <img :src="iconUrl(row.typeID)" alt="" class="dock-icon" :draggable="false" />
            <span class="dock-name">
              <TypeLabel :type-id="row.typeID" :name="nameOf(row.typeID)" :icon="false" new-tab />
              <small v-if="row.slotLabel" class="dock-slot">{{ row.slotLabel }}</small>
            </span>
          </span>

          <n-input-number
            v-if="row.quantity !== undefined"
            :value="row.quantity"
            :min="0"
            size="tiny"
            class="dock-qty"
            @update:value="(value: number | null) => row.onQuantity?.(value ?? 0)"
          />

          <template v-if="row.active !== undefined">
            <span class="dock-active-label">{{ i18n.t('fitting.window.dock.activeShort') }}</span>
            <n-input-number
              :value="row.active"
              :min="0"
              :max="row.maxActive ?? row.quantity ?? row.active"
              size="tiny"
              class="dock-qty"
              @update:value="(value: number | null) => row.onActive?.(value ?? 0)"
            />
          </template>

          <n-dropdown
            v-if="row.options?.length"
            trigger="click"
            placement="bottom-end"
            scrollable
            :options="row.options"
            :menu-props="() => ({ style: 'max-height: 60vh' })"
            @select="(option: string) => row.onOption?.(option)"
          >
            <button
              type="button"
              class="dock-mutate"
              v-tip="i18n.t('fitting.mutation.title')"
              :aria-label="i18n.t('fitting.mutation.title')"
            >
              ⋯
            </button>
          </n-dropdown>

          <button
            v-if="row.podAction"
            type="button"
            class="dock-pod"
            v-tip="i18n.t(`fitting.window.dock.${row.podAction}Hint`)"
            @click="row.onPod?.()"
          >
            {{ i18n.t(`fitting.window.dock.${row.podAction}`) }}
          </button>

          <button
            type="button"
            class="dock-remove"
            v-tip="i18n.t('fitting.window.dock.remove')"
            @click="row.onRemove?.()"
          >
            ×
          </button>

          <div v-if="row.booster" class="dock-effects">
            <label
              v-for="effect in effectsOf(row.typeID)"
              :key="effect.effectID"
              class="dock-effect"
            >
              <span class="dock-effect-label">{{ effectName(effect) }}</span>
              <n-switch
                size="small"
                :value="boosterSideEffects(row.typeID).includes(effect.effectID)"
                :aria-label="effectName(effect)"
                @update:value="(value: boolean) => toggleEffect(row.typeID, effect.effectID, value)"
              />
            </label>
            <span v-if="sideEffects.get(row.typeID)?.length === 0" class="dock-effect-label">
              {{ i18n.t('fitting.conditions.noSideEffects') }}
            </span>
          </div>
        </div>

        <div v-if="section.rows.length === 0" class="dock-empty">
          {{ i18n.t('fitting.window.dock.empty') }}
        </div>

        <TypePicker
          v-if="section.add"
          class="dock-picker"
          :filter="section.add.filter"
          :placeholder="section.add.placeholder"
          @select="section.add.onSelect"
        />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { DropdownOption } from 'naive-ui';
import type { Fit, FitItem } from '@eveshipfit/dogma-engine';
import { getImageUrl } from '@/core/images';
import {
  loadFittingIndexRows,
  pickText,
  type FittingIndexRow,
  type SdeSearchRow,
} from '@/core/sde';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { loadSideEffects, type BoosterSideEffect } from '@/modules/fitting/domain/boosters';
import TypePicker from '@/shared/type/TypePicker.vue';
import { cargoStacks, droneStacks, fighterStacks, stackKey } from '@/modules/fitting/domain/model';
import type { BayStack } from '@/modules/fitting/domain/bayDrag';
import { setIconDragImage } from '@/modules/fitting/ui/dragState';
import { isStandupFighter } from '@/modules/fitting/domain/shipFilter';
import { boosterItems, implantItems, type PodSlot } from '@/modules/fitting/domain/pod';
import { IMPLANT_CATEGORY } from '@/modules/fitting/ui/loadPodSlots';

export type DockAction =
  | { type: 'addCargo'; typeID: number }
  | { type: 'setCargo'; typeID: number; quantity: number }
  | { type: 'removeCargo'; typeID: number }
  | { type: 'addDrone'; typeID: number }
  | { type: 'setDrone'; key: string; quantity: number }
  | { type: 'setDroneActive'; key: string; quantity: number }
  | { type: 'removeDrone'; key: string }
  | { type: 'activatePod'; typeID: number }
  | { type: 'deactivatePod'; slot: PodSlot }
  | { type: 'removePod'; slot: PodSlot }
  | { type: 'setBoosterSideEffect'; typeID: number; effectID: number; enabled: boolean }
  | { type: 'addFighter'; typeID: number }
  | { type: 'setFighter'; typeID: number; quantity: number }
  | { type: 'setFighterActive'; typeID: number; quantity: number }
  | { type: 'removeFighter'; typeID: number };

const props = defineProps<{
  fit: Fit;
  names: Map<number, string>;
  bays: { cargo: number; drone: number; fighter: number };
  capacities: { cargo: number; drone: number; fighter: number };
  droneActive: (key: string) => number;
  fighterActive: (typeID: number) => number;
  droneMaxActive: (key: string) => number;
  fighterMaxActive: (typeID: number) => number;
  boosterSideEffects: (typeID: number) => number[];
  /** 某一组无人机的突变菜单项；没有可用的突变质体时为空 */
  mutationOptions?: (key: string) => DropdownOption[];
  /** 建筑：舰载机只列 Standup 的 */
  structure?: boolean;
  only?: 'implants' | 'boosters' | 'fighters' | 'cargo' | 'drones';
  /** 物品能不能拖出去（手机上没有圆环，不能拖） */
  draggable?: boolean;
}>();

const emit = defineEmits<{
  action: [action: DockAction];
  /** 无人机的突变菜单：哪一组、选了哪一项 */
  mutation: [key: string, option: string];
  /** 开始拖动一叠物品 */
  grab: [event: DragEvent, stack: BayStack];
}>();

const onDragStart = (event: DragEvent, stack: BayStack) => {
  if (!props.draggable) {
    event.preventDefault();
    return;
  }
  setIconDragImage(event, iconUrl(stack.typeID));
  emit('grab', event, stack);
};

const i18n = useI18n();

const open = reactive<Record<string, boolean>>({
  implants: false,
  boosters: false,
  fighters: false,
  cargo: true,
  drones: true,
});

const toggle = (key: string) => {
  open[key] = !open[key];
};

const categoryByType = ref<Map<number, number>>(new Map());

onMounted(async () => {
  try {
    const rows = await loadFittingIndexRows();
    categoryByType.value = new Map(rows.map((row: FittingIndexRow) => [row[0], row[1]]));
  } catch {
    // 过滤退化为不过滤
  }
});

const nameOf = (typeID: number): string => props.names.get(typeID) ?? String(typeID);

const iconUrl = (typeID: number): string => {
  try {
    return getImageUrl({ id: typeID, category: 'types', variation: 'icon', size: 32 });
  } catch {
    return '';
  }
};

const isCategory = (row: SdeSearchRow, category: number): boolean =>
  categoryByType.value.get(row[0]) === category;

const isCopy = (typeID: number): boolean => props.fit.ship.type_id === typeID;

/** 脑插：category 20 且不是增效剂组（303） */
const implantFilter = (row: SdeSearchRow): boolean =>
  isCategory(row, 20) && row[3] !== 303 && !isCopy(row[0]);

/** 增效剂：category 20，group 303 */
const boosterFilter = (row: SdeSearchRow): boolean => isCategory(row, 20) && row[3] === 303;

const langStore = useLanguageStore();

/** 舱里每种增效剂可能出现的副作用（按需从 SDE 读取） */
const sideEffects = ref<Map<number, BoosterSideEffect[]>>(new Map());

watch(
  () => boosterItems(props.fit).map((item) => item.type_id),
  async (typeIDs) => {
    for (const typeID of typeIDs) {
      if (sideEffects.value.has(typeID)) {
        continue;
      }
      try {
        const effects = await loadSideEffects(typeID);
        sideEffects.value = new Map(sideEffects.value).set(typeID, effects);
      } catch {
        // 读取失败时不显示开关，下次打开再试
      }
    }
  },
  { immediate: true },
);

const effectsOf = (typeID: number): BoosterSideEffect[] => sideEffects.value.get(typeID) ?? [];

const effectName = (effect: BoosterSideEffect): string =>
  pickText(effect.name, langStore.getShortLocale() ?? 'en') || String(effect.effectID);

const toggleEffect = (typeID: number, effectID: number, enabled: boolean) =>
  emit('action', { type: 'setBoosterSideEffect', typeID, effectID, enabled });

const capacityText = (used: number, total: number): string =>
  total > 0 ? `${used.toFixed(1)} / ${total.toFixed(1)} m³` : `${used.toFixed(1)} m³`;

interface DockRow {
  key: string;
  typeID: number;
  stack: BayStack;
  quantity?: number;
  active?: number;
  maxActive?: number;
  slotLabel?: string;
  onQuantity?: (value: number) => void;
  onActive?: (value: number) => void;
  booster?: boolean;
  /** 突变无人机：名字单独占一行，后面写原版名字 */
  mutated?: boolean;
  /** 突变菜单 */
  options?: DropdownOption[];
  onOption?: (option: string) => void;
  /** 脑插 / 增效剂：在货柜里可以激活，激活的可以停用 */
  podAction?: 'activate' | 'deactivate';
  onPod?: () => void;
  onRemove?: () => void;
}

const podRow = (item: FitItem): DockRow => {
  const slot: PodSlot = {
    kind: item.slot.type === 'booster' ? 'booster' : 'implant',
    index: 'index' in item.slot ? item.slot.index : 0,
  };
  return {
    key: `${slot.kind}-${slot.index}`,
    typeID: item.type_id,
    stack: {
      bay: slot.kind === 'booster' ? 'boosters' : 'implants',
      typeID: item.type_id,
      slot,
    },
    slotLabel: `#${slot.index}`,
    booster: slot.kind === 'booster',
    podAction: 'deactivate',
    onPod: () => emit('action', { type: 'deactivatePod', slot }),
    onRemove: () => emit('action', { type: 'removePod', slot }),
  };
};

const implantRows = computed<DockRow[]>(() => implantItems(props.fit).map(podRow));

const boosterRows = computed<DockRow[]>(() => boosterItems(props.fit).map(podRow));

const cargoRows = computed<DockRow[]>(() =>
  cargoStacks(props.fit).map((stack): DockRow => ({
    key: `cargo-${stack.typeID}`,
    typeID: stack.typeID,
    stack: { bay: 'cargo', typeID: stack.typeID },
    quantity: stack.quantity,
    onQuantity: (value) =>
      emit('action', { type: 'setCargo', typeID: stack.typeID, quantity: value }),
    podAction: categoryByType.value.get(stack.typeID) === IMPLANT_CATEGORY ? 'activate' : undefined,
    onPod: () => emit('action', { type: 'activatePod', typeID: stack.typeID }),
    onRemove: () => emit('action', { type: 'removeCargo', typeID: stack.typeID }),
  })),
);

const droneRows = computed<DockRow[]>(() =>
  droneStacks(props.fit).map((stack): DockRow => {
    const key = stackKey(stack);
    return {
      key: `drone-${key}`,
      typeID: stack.typeID,
      stack: { bay: 'drones', typeID: stack.typeID, key },
      quantity: stack.quantity,
      mutated: Boolean(stack.item),
      slotLabel: stack.item?.mutation && nameOf(stack.item.mutation.base),
      active: Math.min(stack.quantity, props.droneActive(key)),
      maxActive: props.droneMaxActive(key),
      options: props.mutationOptions?.(key),
      onOption: (option) => emit('mutation', key, option),
      onQuantity: (value) => emit('action', { type: 'setDrone', key, quantity: value }),
      onActive: (value) => emit('action', { type: 'setDroneActive', key, quantity: value }),
      onRemove: () => emit('action', { type: 'removeDrone', key }),
    };
  }),
);

const fighterRows = computed<DockRow[]>(() =>
  fighterStacks(props.fit).map((stack): DockRow => ({
    key: `fighter-${stack.typeID}`,
    typeID: stack.typeID,
    stack: { bay: 'fighters', typeID: stack.typeID },
    quantity: stack.quantity,
    active: Math.min(stack.quantity, props.fighterActive(stack.typeID)),
    maxActive: props.fighterMaxActive(stack.typeID),
    onQuantity: (value) =>
      emit('action', { type: 'setFighter', typeID: stack.typeID, quantity: value }),
    onActive: (value) =>
      emit('action', { type: 'setFighterActive', typeID: stack.typeID, quantity: value }),
    onRemove: () => emit('action', { type: 'removeFighter', typeID: stack.typeID }),
  })),
);

const sections = computed(() =>
  [
    {
      key: 'implants',
      title: i18n.t('fitting.window.dock.implants'),
      summary: `${implantRows.value.length}/10`,
      rows: implantRows.value,
      add: {
        filter: implantFilter,
        placeholder: i18n.t('fitting.window.dock.addImplant'),
        onSelect: (row: SdeSearchRow) => emit('action', { type: 'activatePod', typeID: row[0] }),
      },
    },
    {
      key: 'boosters',
      title: i18n.t('fitting.window.dock.boosters'),
      summary: `${boosterRows.value.length}`,
      rows: boosterRows.value,
      add: {
        filter: boosterFilter,
        placeholder: i18n.t('fitting.window.dock.addBooster'),
        onSelect: (row: SdeSearchRow) => emit('action', { type: 'activatePod', typeID: row[0] }),
      },
    },
    {
      key: 'fighters',
      title: i18n.t('fitting.window.dock.fighters'),
      summary: capacityText(props.bays.fighter, props.capacities.fighter),
      rows: fighterRows.value,
      add: {
        filter: (row: SdeSearchRow) =>
          isCategory(row, 87) && isStandupFighter(row[3]) === props.structure,
        placeholder: i18n.t('fitting.window.dock.addFighter'),
        onSelect: (row: SdeSearchRow) => emit('action', { type: 'addFighter', typeID: row[0] }),
      },
    },
    {
      key: 'cargo',
      title: i18n.t('fitting.window.dock.cargo'),
      summary: capacityText(props.bays.cargo, props.capacities.cargo),
      rows: cargoRows.value,
      add: {
        filter: undefined,
        placeholder: i18n.t('fitting.window.dock.addCargo'),
        onSelect: (row: SdeSearchRow) => emit('action', { type: 'addCargo', typeID: row[0] }),
      },
    },
    {
      key: 'drones',
      title: i18n.t('fitting.window.dock.drones'),
      summary: capacityText(props.bays.drone, props.capacities.drone),
      rows: droneRows.value,
      add: {
        filter: (row: SdeSearchRow) => isCategory(row, 18) && !isCopy(row[0]),
        placeholder: i18n.t('fitting.window.dock.addDrone'),
        onSelect: (row: SdeSearchRow) => emit('action', { type: 'addDrone', typeID: row[0] }),
      },
    },
  ].filter((section) => {
    if (props.only) {
      return section.key === props.only;
    }
    return section.key !== 'fighters' || props.capacities.fighter > 0;
  }),
);
</script>

<style scoped>
.dock {
  container: fit-dock / inline-size;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  overflow-y: auto;
}

.dock-section {
  border: 1px solid var(--line-soft);
  background: var(--panel-inset);
}

.dock-head {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 5px 8px;
  border: 0;
  background: var(--panel-sub);
  color: var(--text-soft);
  font: inherit;
  font-size: var(--t-sm);
  text-align: left;
  cursor: pointer;
}

.dock-caret {
  color: var(--muted);
  transition: transform 0.12s ease;
}

.dock-caret.is-open {
  transform: rotate(90deg);
}

.dock-title {
  color: var(--text);
}

.dock-summary {
  margin-left: auto;
  color: var(--muted);
  font-size: var(--t-xs);
}

.dock-body {
  padding: 4px 6px 6px;
}

.dock-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 2px 0;
  border-top: 1px solid var(--line-soft);
  font-size: var(--t-sm);
}

.dock-row:first-child {
  border-top: 0;
}

.dock-grab {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.dock-grab[draggable='true'] {
  cursor: grab;
}

.dock-icon {
  width: 22px;
  height: 22px;
}

.dock-name {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-soft);
}

.dock-row.is-mutated .dock-grab {
  flex-basis: calc(100% - 28px);
}

/* 无人机和舰载机有两个数量框：窄时名字单独占一行，数量和按钮放到下一行 */
@container fit-dock (max-width: 480px) {
  .dock-row:has(.dock-active-label) {
    justify-content: flex-end;
  }

  .dock-row:has(.dock-active-label) .dock-grab {
    flex-basis: 100%;
  }
}

.dock-slot {
  color: var(--muted);
  margin-left: 4px;
}

.dock-qty {
  flex: none;
  width: 92px;
}

.dock-active-label {
  color: var(--muted);
  font-size: var(--t-xs);
}

.dock-effects {
  display: flex;
  flex-direction: column;
  flex-basis: 100%;
  gap: 2px;
  padding-left: 28px;
}

.dock-effect {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.dock-effect-label {
  color: var(--muted);
  font-size: var(--t-xs);
}

.dock-pod {
  flex: none;
  padding: 1px 6px;
  border: 1px solid var(--line-soft);
  background: transparent;
  color: var(--text-soft);
  cursor: pointer;
  font: inherit;
  font-size: var(--t-xs);
}

.dock-pod:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.dock-mutate,
.dock-remove {
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  font-size: var(--t-base);
}

.dock-mutate:hover {
  color: var(--accent);
}

.dock-remove:hover {
  color: var(--danger, #d76a6a);
}

.dock-empty {
  color: var(--muted);
  font-size: var(--t-xs);
  padding: 2px 0;
}

.dock-picker {
  margin-top: 4px;
  width: 100%;
}
</style>
