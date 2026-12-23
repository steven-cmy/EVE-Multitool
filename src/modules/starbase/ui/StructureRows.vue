<template>
  <p v-if="!rows.length" class="empty-note">{{ $t('starbase.structures.empty') }}</p>
  <div v-else class="rows-scroll">
    <table class="rows">
      <thead>
        <tr>
          <th scope="col">{{ $t('starbase.structures.online') }}</th>
          <th scope="col">{{ $t('starbase.structures.name') }}</th>
          <th scope="col">{{ $t('starbase.structures.quantity') }}</th>
          <th scope="col" class="right">{{ $t('starbase.load.cpu') }}</th>
          <th scope="col" class="right">{{ $t('starbase.load.power') }}</th>
          <th scope="col"></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in items" :key="row.typeID" :class="{ offline: !row.online }">
          <td>
            <n-switch
              size="small"
              :value="row.online"
              :aria-label="`${$t('starbase.structures.online')} ${nameOf(row.typeID)}`"
              @update:value="(online: boolean) => patch(row.typeID, { online })"
            />
          </td>
          <td class="name">
            <TypeLabel :type-id="row.typeID" :name="nameOf(row.typeID)" />
            <div v-if="!canAnchor(row.structure, space)" class="blocked">
              {{ $t('starbase.structures.blocked') }}
            </div>
          </td>
          <td>
            <n-input-number
              size="small"
              class="quantity"
              :value="row.quantity"
              :min="1"
              :max="999"
              :precision="0"
              :input-props="{
                'aria-label': `${$t('starbase.structures.quantity')} ${nameOf(row.typeID)}`,
              }"
              @update:value="
                (quantity: number | null) => quantity && patch(row.typeID, { quantity })
              "
            />
          </td>
          <td class="num right">{{ number(row.structure.cpu * row.quantity) }}</td>
          <td class="num right">{{ number(row.structure.power * row.quantity) }}</td>
          <td>
            <n-button
              text
              :aria-label="`${$t('starbase.structures.remove')} ${nameOf(row.typeID)}`"
              :title="$t('starbase.structures.remove')"
              @click="remove(row.typeID)"
            >
              <template #icon><n-icon :component="X" /></template>
            </n-button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { X } from '@vicons/tabler';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { StarbaseData } from '../domain/data';
import type { PlanRow, Space } from '../domain/plan';
import { canAnchor } from '../domain/stats';
import { useStarbase } from './useStarbase';

const props = defineProps<{
  rows: PlanRow[];
  data: StarbaseData;
  space: Space;
  nameOf: (typeID: number) => string;
}>();
const emit = defineEmits<{ update: [rows: PlanRow[]] }>();
const { number } = useStarbase();

const items = computed(() =>
  props.rows.map((row) => ({ ...row, structure: props.data.structureByID.get(row.typeID)! })),
);
const patch = (typeID: number, change: Partial<PlanRow>) =>
  emit(
    'update',
    props.rows.map((row) => (row.typeID === typeID ? { ...row, ...change } : row)),
  );
const remove = (typeID: number) =>
  emit(
    'update',
    props.rows.filter((row) => row.typeID !== typeID),
  );
</script>

<style scoped>
.rows-scroll {
  overflow-x: auto;
}
.rows {
  width: 100%;
  border-collapse: collapse;
}
.rows th {
  color: var(--muted);
  font-weight: normal;
  font-size: var(--t-sm);
  text-align: left;
  white-space: nowrap;
}
.rows th,
.rows td {
  padding: var(--s2) var(--s3);
  border-bottom: 1px solid var(--line-soft);
}
.rows .right {
  text-align: right;
}
.rows .offline .num {
  color: var(--muted);
  text-decoration: line-through;
}
.rows .name {
  min-width: 150px;
}
.quantity {
  width: 100px;
}
.blocked {
  color: var(--danger);
  font-size: var(--t-sm);
}
</style>
