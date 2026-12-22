<template>
  <div class="editor">
    <n-radio-group v-model:value="kind" size="small" name="overview-appearance">
      <n-radio-button value="flag">{{ $t('overview.appearance.flag') }}</n-radio-button>
      <n-radio-button value="background">{{ $t('overview.appearance.background') }}</n-radio-button>
    </n-radio-group>
    <p class="hint">{{ $t('overview.appearance.hint') }}</p>
    <SortableRows :items="order" @move="reorder">
      <template #default="{ item: state }">
        <n-checkbox
          :checked="enabled.has(state)"
          class="state"
          @update:checked="(on: boolean) => edit((draft) => setEnabled(draft, kind, state, on))"
        >
          <ColorTag
            v-if="kind === 'flag'"
            class="swatch"
            :state="state"
            :color="colorOf(profile, kind, state)"
            :blink="profile.blinks[appearanceKey(kind, state)]"
          />
          <span
            v-else
            class="swatch row"
            :class="{ 'overview-blink': profile.blinks[appearanceKey(kind, state)] }"
            :style="{ background: backgroundCss(colorOf(profile, kind, state)) }"
          ></span>
          {{ stateName(state) }}
        </n-checkbox>
        <n-select
          :value="profile.colors[appearanceKey(kind, state)] ?? ''"
          :options="colorOptions(profile.colors[appearanceKey(kind, state)])"
          :render-label="renderColor"
          size="small"
          class="color"
          :aria-label="$t('overview.appearance.color')"
          @update:value="
            (color: string) => edit((draft) => setStateColor(draft, kind, state, color || null))
          "
        />
        <n-checkbox
          :checked="profile.blinks[appearanceKey(kind, state)] ?? false"
          @update:checked="
            (on: boolean) => edit((draft) => (draft.blinks[appearanceKey(kind, state)] = on))
          "
          >{{ $t('overview.appearance.blink') }}</n-checkbox
        >
      </template>
    </SortableRows>
  </div>
</template>

<script setup lang="ts">
import { computed, h, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { SelectOption } from 'naive-ui';
import {
  appearanceKey,
  enabledOf,
  move,
  orderOf,
  setEnabled,
  setOrder,
  setStateColor,
} from '@/modules/overview/domain/edit';
import { backgroundCss, colorOf } from '@/modules/overview/domain/preview';
import type { AppearanceKind, OverviewProfile } from '@/modules/overview/domain/profile';
import { APPEARANCE_STATES, STATE_COLORS } from '@/modules/overview/domain/states';
import ColorTag from './ColorTag.vue';
import SortableRows from './SortableRows.vue';
import type { Edit } from './useEditor';

const props = defineProps<{ profile: OverviewProfile; edit: Edit }>();
const { t, te } = useI18n();
const kind = ref<AppearanceKind>('flag');

// 旧文件的顺序里可能缺少后来新增的状态：接在最后，启用或拖动后才写进文件
const order = computed(() => {
  const own = orderOf(props.profile, kind.value);
  return [...own, ...APPEARANCE_STATES.filter((state) => !own.includes(state))];
});
const enabled = computed(() => new Set(enabledOf(props.profile, kind.value)));

const stateName = (state: number) =>
  te(`overview.state.s${state}`) ? t(`overview.state.s${state}`) : `#${state}`;

const reorder = (from: number, to: number) => {
  const next = move(order.value, from, to);
  props.edit((draft) => setOrder(draft, kind.value, next));
};

function colorOptions(current: string | undefined): SelectOption[] {
  const options: SelectOption[] = [
    { value: '', label: t('overview.appearance.gameDefault') },
    ...Object.keys(STATE_COLORS).map((name) => ({
      value: name,
      label: t(`overview.color.${name}`),
      css: STATE_COLORS[name],
    })),
  ];
  if (current && !(current in STATE_COLORS)) options.push({ value: current, label: current });
  return options;
}
const renderColor = (option: SelectOption) =>
  h('span', [
    typeof option.css === 'string'
      ? h('span', {
          style: {
            display: 'inline-block',
            width: '10px',
            height: '10px',
            marginRight: '6px',
            border: '1px solid var(--line-strong)',
            background: option.css,
          },
        })
      : null,
    String(option.label),
  ]);
</script>

<style scoped>
.editor {
  display: grid;
  gap: var(--s4);
}
.hint {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-sm);
}
.state {
  flex: 1;
  min-width: 0;
}
.swatch {
  display: inline-block;
  margin-right: var(--s2);
  vertical-align: -1px;
}
.swatch.row {
  width: 24px;
  height: 11px;
  outline: 1px solid var(--line-soft);
}
.color {
  flex: none;
  width: 130px;
}
</style>
