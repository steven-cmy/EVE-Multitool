<template>
  <div>
    <p class="hint">
      {{ $t('help.about') }}
      <HelpHint :label="$t('help.about')">{{
        $t('overview.tabs.hint', { max: MAX_TABS })
      }}</HelpHint>
    </p>
    <SortableRows :items="profile.tabs.map((_, index) => index)" @move="reorder">
      <template #default="{ index }">
        <div v-if="profile.tabs[index]" class="tab">
          <div class="line">
            <n-button
              size="tiny"
              :type="index === active ? 'primary' : 'default'"
              :aria-pressed="index === active"
              @click="emit('activate', index)"
              >{{ $t('overview.tabs.preview') }}</n-button
            >
            <n-input
              :value="profile.tabs[index]!.name"
              size="small"
              class="name"
              :aria-label="$t('overview.tabs.name')"
              @update:value="(name: string) => change(index, (tab) => (tab.name = name), 'name')"
            />
            <ColorField
              :value="hexOf(profile.tabs[index]!)"
              :label="$t('overview.tabs.color')"
              :title="$t('overview.tabs.color')"
              clearable
              @update:value="
                (hex) => change(index, (tab) => (tab.color = hex ? hexToRgb(hex) : null), 'color')
              "
            />
            <MarkupColors
              :text="profile.tabs[index]!.name"
              @update:text="(name) => change(index, (tab) => (tab.name = name), 'name-color')"
            />
            <n-button
              quaternary
              size="tiny"
              :disabled="profile.tabs.length < 2"
              @click="remove(index)"
              >{{ $t('overview.delete') }}</n-button
            >
          </div>
          <div class="line">
            <label class="field">
              <span>{{ $t('overview.tabs.overview') }}</span>
              <n-select
                :value="profile.tabs[index]!.overview"
                :options="optionsFor(profile.tabs[index]!.overview)"
                size="small"
                filterable
                :filter="filterByName"
                :placeholder="$t('overview.tabs.unset')"
                @update:value="(name: string) => change(index, (tab) => (tab.overview = name))"
              />
            </label>
            <div class="field wide">
              <span>{{ $t('overview.tabs.bracket') }}</span>
              <n-checkbox
                :checked="profile.tabs[index]!.bracket === BRACKET_SHOW_ALL"
                size="small"
                @update:checked="(on: boolean) => showAll(index, on)"
                >{{ $t('overview.tabs.showAll') }}</n-checkbox
              >
              <n-select
                v-if="profile.tabs[index]!.bracket !== BRACKET_SHOW_ALL"
                :value="profile.tabs[index]!.bracket"
                :options="optionsFor(profile.tabs[index]!.bracket)"
                size="small"
                filterable
                :filter="filterByName"
                :placeholder="$t('overview.tabs.unset')"
                :aria-label="$t('overview.tabs.bracket')"
                @update:value="(name: string) => change(index, (tab) => setBracket(tab, name))"
              />
            </div>
          </div>
        </div>
      </template>
    </SortableRows>
    <n-button size="small" class="add" :disabled="profile.tabs.length >= MAX_TABS" @click="add">{{
      $t('overview.tabs.add')
    }}</n-button>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { filterByName } from '@/shared/names/filterByName';
import { useI18n } from 'vue-i18n';
import type { SelectOption } from 'naive-ui';
import { move, setBracket } from '@/modules/overview/domain/edit';
import { hexToRgb, plainText, rgbToHex } from '@/modules/overview/domain/preview';
import {
  BRACKET_SHOW_ALL,
  MAX_TABS,
  type OverviewProfile,
  type OverviewTab,
} from '@/modules/overview/domain/profile';
import ColorField from './ColorField.vue';
import MarkupColors from './MarkupColors.vue';
import SortableRows from './SortableRows.vue';
import type { Edit } from './useEditor';
import type { ShowAll } from './useShowAll';

const props = defineProps<{
  profile: OverviewProfile;
  active: number;
  edit: Edit;
  showAll: ShowAll;
}>();
const emit = defineEmits<{ activate: [index: number] }>();
const { t } = useI18n();

const hexOf = (tab: OverviewTab) => (tab.color ? rgbToHex(tab.color) : null);

function optionsFor(current: string | null): SelectOption[] {
  const options: SelectOption[] = props.profile.presets.map((preset) => ({
    value: preset.name,
    label: plainText(preset.name),
  }));
  // 引用了客户端内置预设（内容不在文件里）：保留原值，能看到也能换掉
  if (current && !options.some((option) => option.value === current))
    options.push({ value: current, label: t('overview.tabs.builtin', { name: current }) });
  return options;
}

const change = (index: number, apply: (tab: OverviewTab) => unknown, key = '') =>
  props.edit((draft) => void apply(draft.tabs[index]!), key && `tab-${index}-${key}`);

function reorder(from: number, to: number) {
  props.edit((draft) => (draft.tabs = move(draft.tabs, from, to)));
  if (from === props.active) emit('activate', to);
  else if (from < props.active && to >= props.active) emit('activate', props.active - 1);
  else if (from > props.active && to <= props.active) emit('activate', props.active + 1);
}
function remove(index: number) {
  const last = props.profile.tabs.length - 1;
  props.edit((draft) => draft.tabs.splice(index, 1));
  if (index < props.active || props.active === last)
    emit('activate', Math.max(0, props.active - 1));
}
function add() {
  const index = props.profile.tabs.length;
  props.edit((draft) =>
    draft.tabs.push({
      name: t('overview.tabs.newName'),
      color: null,
      overview: draft.presets[0]?.name ?? null,
      bracket: BRACKET_SHOW_ALL,
      extra: [],
    }),
  );
  emit('activate', index);
}
</script>

<style scoped>
.tab {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: var(--s2);
  padding: var(--s3) 0;
}
.line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s4);
}
.name {
  flex: 1 1 140px;
}
.field {
  flex: 1 1 180px;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: var(--s3);
}
.field.wide {
  flex-basis: 300px;
}
.field > span {
  flex: none;
  font-size: var(--t-sm);
  color: var(--muted);
}
.field :deep(.n-checkbox) {
  flex: none;
  white-space: nowrap;
}
.field :deep(.n-select) {
  min-width: 110px;
}
.hint {
  margin: 0 0 var(--s4);
  color: var(--muted);
  font-size: var(--t-sm);
}
.add {
  margin-top: var(--s4);
}
</style>
