<template>
  <div class="heat">
    <p class="heat-hint">{{ t('fitting.heat.hint') }}</p>
    <div v-if="error" class="heat-note is-error">{{ error }}</div>
    <div v-else-if="racks.length === 0" class="heat-note">
      {{ t(loading ? 'fitting.loading' : 'fitting.heat.nothing') }}
    </div>
    <template v-else>
      <section v-for="rack in racks" :key="rack.kind" class="heat-rack" :data-rack="rack.kind">
        <h4>{{ titles[rack.kind] }}</h4>
        <div class="heat-strips">
          <div v-for="strip in stripsOf(rack)" :key="strip.label" class="heat-strip">
            <span class="heat-strip-label">{{ strip.label }}</span>
            <span
              v-for="(row, index) in strip.slots"
              :key="index"
              class="heat-slot"
              :class="{ 'is-hot': row?.overheat, 'is-moved': row && row.from !== row.to }"
              :title="row ? typeName(row.typeID) : t('fitting.heat.emptySlot')"
            >
              <img v-if="row" :src="iconUrl(row.typeID)" alt="" class="heat-icon" />
            </span>
          </div>
        </div>
        <p v-if="!rack.moved" class="heat-same">
          {{ t(rack.rows.some((row) => row.overheat) ? 'fitting.heat.same' : 'fitting.heat.cold') }}
        </p>
        <table class="heat-table">
          <thead>
            <tr>
              <th>{{ t('fitting.heat.module') }}</th>
              <th>{{ t('fitting.heat.overheat') }}</th>
              <th>{{ t('fitting.heat.priority') }}</th>
              <th>{{ t('fitting.heat.slot') }}</th>
              <th>{{ t('fitting.heat.burnout') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rack.rows" :key="row.key" :data-slot="row.key">
              <td class="heat-name"><TypeLabel :type-id="row.typeID" :name="typeName(row.typeID)" :icon="false" new-tab /></td>
              <td>
                <n-checkbox
                  v-if="row.canOverheat"
                  :checked="row.overheat"
                  :aria-label="`${t('fitting.heat.overheat')} · ${typeName(row.typeID)}`"
                  @update:checked="(overheat: boolean) => emit('change', row.key, { overheat })"
                />
              </td>
              <td>
                <n-select
                  :value="row.priority"
                  :options="priorityOptions"
                  size="tiny"
                  class="heat-priority"
                  :aria-label="`${t('fitting.heat.priority')} · ${typeName(row.typeID)}`"
                  @update:value="(priority: HeatPriority) => emit('change', row.key, { priority })"
                />
              </td>
              <td class="num">
                {{ row.from + 1 }}<template v-if="row.from !== row.to"> → {{ row.to + 1 }}</template>
              </td>
              <td class="num" :class="trendOf(row)">
                {{ minutesSeconds(row.before)
                }}<template v-if="trendOf(row)"> → {{ minutesSeconds(row.after) }}</template>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
      <p class="heat-hint">{{ t('fitting.heat.burnoutHint') }}</p>
    </template>
    <div class="heat-actions">
      <n-button
        size="small"
        type="primary"
        class="heat-apply"
        :disabled="!racks.some((rack) => rack.moved)"
        @click="emit('apply')"
      >
        {{ t('fitting.heat.apply') }}
      </n-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { NButton, NCheckbox, NSelect } from 'naive-ui';
import { getImageUrl } from '@/core/images';
import { minutesSeconds } from '@/modules/fitting/domain/gameFormat';
import { HEAT_PRIORITIES, type HeatPriority } from '@/modules/fitting/domain/heatOrder';
import type { RackKind } from '@/modules/fitting/domain/model';
import type { HeatRackView, HeatRow } from '@/modules/fitting/ui/useFitHeat';
import TypeLabel from '@/shared/type/TypeLabel.vue';

/** 按超载热量优化槽位顺序：每排的前后对比、哪些装备会超载、先保护谁 */
defineProps<{
  racks: HeatRackView[];
  loading: boolean;
  error?: string;
  titles: Record<RackKind, string>;
  typeName: (typeID: number) => string;
}>();

const emit = defineEmits<{
  change: [key: string, change: { overheat?: boolean; priority?: HeatPriority }];
  apply: [];
}>();

const { t } = useI18n();

const priorityOptions = computed(() =>
  HEAT_PRIORITIES.map((value) => ({ value, label: t(`fitting.heat.level.${value}`) })),
);

const iconUrl = (id: number) =>
  getImageUrl({ id, category: 'types', variation: 'icon', size: 32 });

const stripsOf = (rack: HeatRackView) => [
  { label: t('fitting.heat.current'), slots: rack.current },
  { label: t('fitting.heat.optimized'), slots: rack.optimized },
];

/** 显示出来的时间有变化时才标出 */
const trendOf = (row: HeatRow): string | undefined =>
  minutesSeconds(row.before) === minutesSeconds(row.after)
    ? undefined
    : row.after > row.before
      ? 'is-better'
      : 'is-worse';
</script>

<style scoped>
.heat {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  font-size: var(--t-sm);
}

.heat-hint,
.heat-same {
  margin: 0;
  color: var(--muted);
}

.heat-note {
  display: grid;
  min-height: 160px;
  color: var(--muted);
  place-items: center;
}

.heat-note.is-error {
  color: var(--danger);
}

.heat-rack {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding-top: var(--s3);
  border-top: 1px solid var(--line-soft);
}

.heat-rack h4 {
  margin: 0;
  color: var(--text-soft);
}

.heat-strips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3) var(--s5);
}

.heat-strip {
  display: flex;
  align-items: center;
  gap: 3px;
}

.heat-strip-label {
  min-width: 4em;
  color: var(--muted);
}

.heat-slot {
  width: 30px;
  height: 30px;
  flex: none;
  border: 1px solid var(--line-soft);
}

.heat-slot.is-moved {
  border-color: var(--text-soft);
}

.heat-slot.is-hot {
  box-shadow: inset 0 -3px 0 var(--danger);
}

.heat-icon {
  display: block;
  width: 100%;
  height: calc(100% - 3px);
  object-fit: contain;
}

.heat-table {
  width: 100%;
  border-collapse: collapse;
}

.heat-table th {
  color: var(--muted);
  font-weight: normal;
  text-align: left;
}

.heat-table th,
.heat-table td {
  padding: 3px var(--s3) 3px 0;
}

.heat-name {
  width: 45%;
}

.heat-priority {
  width: 84px;
}

.heat-table .num {
  white-space: nowrap;
}

@media (max-width: 600px) {
  .heat-name {
    width: auto;
  }

  .heat-priority {
    width: 58px;
  }
}

.is-better {
  color: var(--ok);
}

.is-worse {
  color: var(--warn);
}

.heat-actions {
  display: flex;
  justify-content: flex-end;
}
</style>
