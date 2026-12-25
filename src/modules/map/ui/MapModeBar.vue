<template>
  <div class="modes" data-test="map-modes">
    <div v-if="open" class="list">
      <p>{{ $t(`map.modes.${group}`) }}</p>
      <div class="items" role="menu" :aria-label="$t(`map.modes.${group}`)">
        <button
          v-for="item in MODES[group]"
          :key="item.id"
          type="button"
          role="menuitemradio"
          :aria-checked="item === current.item"
          :aria-disabled="!item.coloring"
          :class="{ on: item === current.item, off: !item.coloring }"
          :title="item.coloring ? undefined : $t('map.planned.hint')"
          :data-test="`mode-item-${item.id}`"
          @click="pick(item)"
        >
          {{ $t(item.label) }}
        </button>
      </div>
    </div>
    <button
      type="button"
      class="current"
      :aria-expanded="open"
      data-test="map-mode-name"
      @click="toggle(current.group)"
    >
      {{ $t(`map.modes.${current.group}`) }} · {{ $t(current.item.label) }}
    </button>
    <div role="toolbar" class="groups" :aria-label="$t('map.color.label')">
      <HudButton
        v-for="id in MODE_GROUPS"
        :key="id"
        :class="{ divided: id === 'space' }"
        :icon="ICONS[id]"
        :label="$t(`map.modes.${id}`)"
        :on="current.group === id"
        :expanded="open && group === id"
        :data-test="`mode-${id}`"
        @click="toggle(id)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, type Component } from 'vue';
import {
  Award,
  BuildingFactory,
  ChartBar,
  Crown,
  Hexagon,
  MiliratyAward,
  Planet,
  Settings,
  Sun,
  Target,
  User,
} from '@vicons/tabler';
import { MODE_GROUPS, modeOf, MODES, type ModeGroupID, type ModeItem } from '../domain/modes';
import HudButton from './HudButton.vue';

/** 图下方正中：按类别选着色，和游戏里的筛选栏一样 */
const props = defineProps<{ coloring: string; variant: string }>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ pick: [coloring: string, variant?: string] }>();

const ICONS: Record<ModeGroupID, Component> = {
  corporation: Award,
  militia: MiliratyAward,
  insurgency: Hexagon,
  services: Settings,
  planets: Planet,
  space: Sun,
  statistics: ChartBar,
  industry: BuildingFactory,
  conflict: Target,
  sovereignty: Crown,
  personal: User,
};
const current = computed(() => modeOf(props.coloring, props.variant));
const group = ref<ModeGroupID>(current.value.group);
const pick = (item: ModeItem) => {
  if (!item.coloring) return;
  emit('pick', item.coloring, item.variant);
  open.value = false;
};
const toggle = (next: ModeGroupID) => {
  open.value = !(open.value && group.value === next);
  group.value = next;
};
</script>

<style scoped>
.modes {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--s1);
}
.current {
  min-width: 250px;
  padding: var(--s1) var(--s3);
  font: inherit;
  font-size: var(--t-sm);
  text-align: left;
  color: #e6ebf3;
  background: rgb(32 38 48 / 0.85);
  border: 0;
  border-left: 2px solid var(--accent);
  cursor: pointer;
}
.groups {
  display: flex;
  justify-content: center;
  max-width: 100%;
}
/* 手机上缩窄，保持一行 */
.groups :deep(.hud-button) {
  flex: 0 1 32px;
  min-width: 0;
}
.divided {
  position: relative;
  margin-left: 9px;
}
.divided::before {
  position: absolute;
  top: 4px;
  bottom: 4px;
  left: -5px;
  border-left: 1px solid #3a4250;
  content: '';
}
/* 浮在上面，打开时旁边的按钮不动 */
.list {
  position: absolute;
  bottom: calc(100% + var(--s1));
  z-index: 2;
  width: 480px;
  max-width: calc(100vw - 48px);
  max-height: 50vh;
  overflow-y: auto;
  padding: var(--s2);
  background: var(--panel);
  border: 1px solid var(--border);
}
.list p {
  margin: 0 0 var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}
.items {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 3px var(--s2);
}
.items button {
  padding: var(--s1) var(--s3);
  font: inherit;
  text-align: left;
  color: inherit;
  background: rgb(60 70 88 / 0.2);
  border: 0;
  border-left: 2px solid transparent;
  cursor: pointer;
}
.items button:not(.off):hover,
.items button.on {
  background: rgb(60 70 88 / 0.5);
}
.items button.on {
  border-left-color: var(--accent);
}
.items button.off {
  color: var(--muted);
  opacity: 0.55;
  cursor: not-allowed;
}
</style>
