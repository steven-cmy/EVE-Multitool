<template>
  <div class="editor">
    <div class="line">
      <n-select
        :value="preset?.name"
        :options="presetOptions"
        size="small"
        filterable
        :filter="filterByName"
        class="pick"
        :aria-label="$t('overview.presets.pick')"
        @update:value="(name: string) => emit('select', name)"
      />
      <n-button size="small" @click="create()">{{ $t('overview.presets.add') }}</n-button>
      <n-button size="small" :disabled="!preset" @click="create(preset)">{{
        $t('overview.presets.duplicate')
      }}</n-button>
      <n-popconfirm @positive-click="remove">
        <template #trigger>
          <n-button size="small" :disabled="!preset || profile.presets.length < 2">{{
            $t('overview.delete')
          }}</n-button>
        </template>
        {{
          usedBy.length
            ? $t('overview.presets.deleteUsed', { tabs: usedBy.join(' / ') })
            : $t('overview.presets.deleteConfirm')
        }}
      </n-popconfirm>
    </div>

    <template v-if="preset">
      <div class="line">
        <n-input
          v-model:value="nameDraft"
          size="small"
          class="pick"
          :status="nameTaken ? 'error' : undefined"
          :aria-label="$t('overview.presets.name')"
          @blur="rename"
          @keyup.enter="rename"
        />
        <MarkupColors :text="preset.name" @update:text="recolor" />
        <span v-if="nameTaken" class="error" role="alert">{{ $t('overview.presets.taken') }}</span>
      </div>

      <h3>
        {{ $t('overview.presets.groups') }} <small>{{ preset.groups.length }}</small>
      </h3>
      <n-alert v-if="groups.failed.value" type="error" :show-icon="false">
        {{ $t('overview.groupsFailed') }}
        <n-button size="tiny" @click="groups.load">{{ $t('overview.retry') }}</n-button>
      </n-alert>
      <n-input
        v-model:value="search"
        size="small"
        clearable
        :placeholder="$t('overview.presets.search')"
      />
      <n-checkbox v-model:checked="onlyUnlisted" :disabled="unlisted.size === 0 && !onlyUnlisted">{{
        $t('overview.presets.unlisted', { n: unlisted.size })
      }}</n-checkbox>
      <div class="tree">
        <section v-for="bucket in shownBuckets" :key="bucket.categoryID">
          <div class="category">
            <button
              type="button"
              class="toggle"
              :aria-expanded="isOpen(bucket.categoryID)"
              @click="toggleOpen(bucket.categoryID)"
            >
              {{ isOpen(bucket.categoryID) ? '▾' : '▸' }}
              {{
                bucket.categoryID === CATEGORY_UNKNOWN
                  ? $t('overview.presets.unknownGroups')
                  : groups.categoryName(bucket.categoryID)
              }}
              <small>{{ countOn(bucket.groupIDs) }} / {{ bucket.groupIDs.length }}</small>
              <span v-if="countNew(bucket.groupIDs)" class="new" :title="newHint"
                >{{ $t('overview.presets.new') }} {{ countNew(bucket.groupIDs) }}</span
              >
            </button>
            <n-checkbox
              :checked="countOn(bucket.groupIDs) === bucket.groupIDs.length"
              :indeterminate="
                countOn(bucket.groupIDs) > 0 && countOn(bucket.groupIDs) < bucket.groupIDs.length
              "
              @update:checked="(on: boolean) => toggle(bucket.groupIDs, on)"
              >{{ $t('overview.presets.all') }}</n-checkbox
            >
          </div>
          <div v-if="isOpen(bucket.categoryID)" class="groups">
            <n-checkbox
              v-for="id in bucket.groupIDs"
              :key="id"
              :checked="selected.has(id)"
              @update:checked="(on: boolean) => toggle([id], on)"
              >{{ groups.groupName(id) }}
              <span v-if="fresh.has(id)" class="new" :title="newHint">{{
                $t('overview.presets.new')
              }}</span></n-checkbox
            >
          </div>
        </section>
        <p v-if="shownBuckets.length === 0 && buckets.length > 0" class="hint">
          {{ $t('overview.presets.noMatch') }}
        </p>
      </div>

      <h3>
        {{ $t('overview.presets.states') }}
        <HelpHint :label="$t('help.about')">{{ $t('overview.presets.statesHint') }}</HelpHint>
      </h3>
      <div v-for="state in FILTER_STATES" :key="state" class="state">
        <span>{{ $t(`overview.state.s${state}`) }}</span>
        <n-radio-group
          :value="stateMode(preset, state)"
          size="small"
          :name="`overview-state-${state}`"
          @update:value="(mode: StateMode) => change((item) => setStateMode(item, state, mode))"
        >
          <n-radio-button value="always">{{ $t('overview.presets.always') }}</n-radio-button>
          <n-radio-button value="hide">{{ $t('overview.presets.hide') }}</n-radio-button>
          <n-radio-button value="show">{{ $t('overview.presets.show') }}</n-radio-button>
        </n-radio-group>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { filterByName } from '@/shared/names/filterByName';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  addPreset,
  removePreset,
  renamePreset,
  setMembers,
  setStateMode,
  stateMode,
  tabsUsing,
  type StateMode,
} from '@/modules/overview/domain/edit';
import {
  bucketGroups,
  CATEGORY_UNKNOWN,
  CURRENT_EXPANSION,
  newGroups,
  unlistedGroups,
} from '@/modules/overview/domain/groups';
import { plainText } from '@/modules/overview/domain/preview';
import type { OverviewPreset, OverviewProfile } from '@/modules/overview/domain/profile';
import { FILTER_STATES } from '@/modules/overview/domain/states';
import MarkupColors from './MarkupColors.vue';
import type { Edit } from './useEditor';
import type { Groups } from './useGroups';

const props = defineProps<{
  profile: OverviewProfile;
  selectedName?: string;
  edit: Edit;
  groups: Groups;
}>();
const emit = defineEmits<{ select: [name: string] }>();
const { t } = useI18n();

const preset = computed(
  () =>
    props.profile.presets.find((item) => item.name === props.selectedName) ??
    props.profile.presets[0],
);
const presetOptions = computed(() =>
  props.profile.presets.map((item) => ({ value: item.name, label: plainText(item.name) })),
);
const usedBy = computed(() =>
  preset.value ? tabsUsing(props.profile, preset.value.name).map((tab) => plainText(tab.name)) : [],
);

const change = (apply: (preset: OverviewPreset) => void) => {
  const name = preset.value?.name;
  props.edit((draft) => {
    const target = draft.presets.find((item) => item.name === name);
    if (target) apply(target);
  });
};

const nameDraft = ref('');
const nameTaken = ref(false);
watch(
  () => preset.value?.name,
  (name) => {
    nameDraft.value = name ?? '';
    nameTaken.value = false;
  },
  { immediate: true },
);
function applyName(to: string, key = ''): boolean {
  const from = preset.value?.name;
  if (from === undefined || from === to) return true;
  if (!to.trim() || props.profile.presets.some((item) => item.name === to)) return false;
  props.edit((draft) => void renamePreset(draft, from, to), key);
  emit('select', to);
  return true;
}
const rename = () => (nameTaken.value = !applyName(nameDraft.value));
const recolor = (name: string) => (nameTaken.value = !applyName(name, 'preset-color'));

function create(from?: OverviewPreset) {
  let name = '';
  props.edit((draft) => {
    name = addPreset(draft, from?.name ?? t('overview.presets.newName'), from).name;
  });
  emit('select', name);
}
function remove() {
  const name = preset.value?.name;
  if (name !== undefined) props.edit((draft) => void removePreset(draft, name));
}

const search = ref('');
const open = ref(new Set<number>());
const selected = computed(() => new Set(preset.value?.groups));
const listed = computed(() => props.profile.presets.flatMap((item) => item.groups));
const unlisted = computed(() => new Set(unlistedGroups(props.groups.groups.value, listed.value)));

/** 当前大版本新加的组 */
const fresh = computed(() => newGroups(props.groups.groups.value));
const newHint = computed(() => t('overview.presets.newHint', CURRENT_EXPANSION));
const countNew = (ids: number[]) => ids.filter((id) => fresh.value.has(id)).length;

const onlyUnlisted = ref(false);
/** 打开筛选那一刻的名单：勾选之后那一行不能马上消失 */
const frozen = ref(new Set<number>());
watch(onlyUnlisted, (on) => (frozen.value = on ? unlisted.value : new Set()));

// 用全部预设里的组来补，取消勾选后那一行不会消失
const buckets = computed(() =>
  props.groups.groups.value.length
    ? bucketGroups(props.groups.groups.value, listed.value).map((bucket) => ({
        ...bucket,
        groupIDs: [...bucket.groupIDs].sort((a, b) =>
          props.groups.groupName(a).localeCompare(props.groups.groupName(b)),
        ),
      }))
    : [],
);
const words = computed(() => search.value.trim().toLowerCase());
const filtering = computed(() => words.value !== '' || onlyUnlisted.value);
const shownBuckets = computed(() => {
  if (!filtering.value) return buckets.value;
  return buckets.value
    .map((bucket) => ({
      ...bucket,
      groupIDs: bucket.groupIDs.filter(
        (id) =>
          (!onlyUnlisted.value || frozen.value.has(id)) &&
          props.groups.groupSearch(id).includes(words.value),
      ),
    }))
    .filter((bucket) => bucket.groupIDs.length > 0);
});
const isOpen = (id: number) => filtering.value || open.value.has(id);
function toggleOpen(id: number) {
  const next = new Set(open.value);
  if (!next.delete(id)) next.add(id);
  open.value = next;
}
const countOn = (ids: number[]) => ids.filter((id) => selected.value.has(id)).length;
const toggle = (ids: number[], on: boolean) =>
  change((item) => (item.groups = setMembers(item.groups, ids, on)));
</script>

<style scoped>
.editor {
  display: grid;
  gap: var(--s4);
}
.line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s4);
}
.pick {
  flex: 1 1 200px;
}
h3 {
  margin: var(--s4) 0 0;
  font-size: var(--t-base);
}
small {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.hint {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-sm);
}
.error {
  color: var(--danger);
  font-size: var(--t-sm);
}
.tree {
  max-height: 420px;
  overflow: auto;
  border: 1px solid var(--line-soft);
}
.category {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--s2) var(--s4);
  background: var(--panel-2);
  border-bottom: 1px solid var(--line-soft);
}
.toggle {
  flex: 1;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.new {
  display: inline-block;
  margin-left: var(--s1);
  padding: 0 4px;
  border-radius: 2px;
  background: var(--warn);
  color: #14100a;
  font-size: 10px;
  font-weight: 700;
  line-height: 14px;
  vertical-align: 1px;
}
.groups {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: var(--s1) var(--s4);
  padding: var(--s3) var(--s6);
}
.state {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2) var(--s4);
  padding-bottom: var(--s2);
  border-bottom: 1px solid var(--line-soft);
}
</style>
