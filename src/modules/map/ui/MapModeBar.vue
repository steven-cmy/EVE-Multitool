<template>
  <div class="modes" data-test="map-modes">
    <ul v-if="open" class="list" role="menu" :aria-label="$t(`map.modes.${group.id}`)">
      <li class="muted">{{ $t(`map.modes.${group.id}`) }}</li>
      <li v-for="id in group.colorings" :key="id">
        <button
          type="button"
          role="menuitemradio"
          :aria-checked="id === value"
          :class="{ on: id === value }"
          @click="pick(id)"
        >
          {{ $t(`map.color.${id}`) }}
        </button>
      </li>
    </ul>
    <button
      type="button"
      class="current"
      :aria-expanded="open"
      data-test="map-mode-name"
      @click="toggle(groupOfColoring(value))"
    >
      {{ $t(`map.color.${value}`) }}{{ detail ? ` · ${detail}` : '' }}
    </button>
    <div role="toolbar" :aria-label="$t('map.color.label')">
      <HudButton
        v-for="item in COLOR_GROUPS"
        :key="item.id"
        :icon="ICONS[item.id]"
        :label="$t(`map.modes.${item.id}`)"
        :on="item.colorings.includes(value)"
        :expanded="open && group.id === item.id"
        :data-test="`mode-${item.id}`"
        @click="toggle(item)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { shallowRef, type Component } from 'vue';
import {
  BuildingFactory,
  ChartBar,
  Crown,
  Planet,
  ShieldCheck,
  Target,
  User,
} from '@vicons/tabler';
import {
  COLOR_GROUPS,
  groupOfColoring,
  type ColorGroup,
  type ColorGroupID,
} from '../domain/coloring';
import HudButton from './HudButton.vue';

/** 图下方正中：按类别选着色，和游戏里的筛选栏一样 */
const props = defineProps<{ value: string; detail: string }>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ 'update:value': [id: string] }>();

const ICONS: Record<ColorGroupID, Component> = {
  space: ShieldCheck,
  statistics: ChartBar,
  planets: Planet,
  industry: BuildingFactory,
  conflict: Target,
  sovereignty: Crown,
  personal: User,
};
const group = shallowRef<ColorGroup>(groupOfColoring(props.value));
const pick = (id: string) => {
  emit('update:value', id);
  open.value = false;
};
/** 只有一种着色的类别直接选上 */
const toggle = (next: ColorGroup) => {
  const again = open.value && group.value === next;
  group.value = next;
  if (next.colorings.length === 1) pick(next.colorings[0]!);
  else open.value = !again;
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
/* 浮在上面，打开时旁边的按钮不动 */
.list {
  position: absolute;
  bottom: calc(100% + var(--s1));
  z-index: 2;
  min-width: 250px;
  margin: 0;
  padding: var(--s1) 0;
  list-style: none;
  background: var(--panel);
  border: 1px solid var(--border);
}
.list .muted {
  padding: var(--s1) var(--s3);
  font-size: var(--t-sm);
  color: var(--muted);
}
.list button {
  width: 100%;
  padding: var(--s1) var(--s3);
  font: inherit;
  text-align: left;
  color: inherit;
  background: none;
  border: 0;
  cursor: pointer;
}
.list button:hover,
.list button.on {
  background: rgb(60 70 88 / 0.5);
}
.list button.on {
  color: var(--accent);
}
</style>
