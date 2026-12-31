<template>
  <section>
    <h2>{{ $t('starbase.weapons.title') }}</h2>
    <p v-if="!weapons.length" class="empty-note">{{ $t('starbase.weapons.empty') }}</p>
    <template v-else>
      <dl class="wp-facts">
        <dt>{{ $t('starbase.weapons.total') }}</dt>
        <dd class="num wp-total">{{ number(totals.dps) }} DPS</dd>
        <dt>{{ $t('starbase.weapons.volley') }}</dt>
        <dd class="num">{{ number(totals.volley) }}</dd>
      </dl>
      <TypeBars :fills="shares(totals.dpsByType)" :labels="numbers(totals.dpsByType)" />
      <div class="wp-scroll">
        <table class="wp-table">
          <thead>
            <tr>
              <th scope="col">{{ $t('starbase.weapons.battery') }}</th>
              <th scope="col">{{ $t('starbase.structures.quantity') }}</th>
              <th scope="col">{{ $t('starbase.weapons.ammo') }}</th>
              <th scope="col" class="right">DPS</th>
              <th scope="col" class="right">{{ $t('starbase.weapons.volley') }}</th>
              <th scope="col" class="right">{{ $t('starbase.weapons.cycle') }}</th>
              <th scope="col" class="right">{{ $t('starbase.weapons.range') }}</th>
              <th scope="col" class="right">{{ $t('starbase.weapons.falloff') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="item in weapons"
              :key="item.row.typeID"
              :class="{ offline: !item.row.online }"
            >
              <td>
                <TypeLabel :type-id="item.row.typeID" :name="nameOf(item.row.typeID)" />
                <div v-if="!item.row.online" class="muted wp-small">
                  {{ $t('starbase.weapons.offline') }}
                </div>
              </td>
              <td>
                <QuantityInput
                  :value="item.row.quantity"
                  :name="nameOf(item.row.typeID)"
                  @update="(quantity) => emit('change', item.row.typeID, { quantity })"
                />
              </td>
              <td class="wp-ammo">
                <n-select
                  size="small"
                  filterable
                  :filter="filterByName"
                  :value="item.ammo.typeID"
                  :options="ammoOptions(item)"
                  :input-props="{
                    'aria-label': `${$t('starbase.weapons.ammo')} ${nameOf(item.row.typeID)}`,
                  }"
                  @update:value="(ammo: number) => emit('change', item.row.typeID, { ammo })"
                />
              </td>
              <td class="num right">{{ number(item.stats.dps * item.row.quantity) }}</td>
              <td class="num right">{{ number(item.stats.volley * item.row.quantity) }}</td>
              <td class="num right">{{ number(item.stats.cycle, 2) }} s</td>
              <td class="num right">{{ km(item.stats.range) }}</td>
              <td class="num right">{{ km(item.stats.falloff) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <h3>{{ $t('starbase.weapons.compare') }}</h3>
    <div class="wp-controls">
      <n-select
        class="wp-battery"
        filterable
        :value="compared?.typeID ?? null"
        :options="batteryOptions"
        :filter="matches"
        :placeholder="$t('starbase.weapons.battery')"
        :input-props="{ 'aria-label': $t('starbase.weapons.battery') }"
        @update:value="(typeID: number) => (picked = typeID)"
      />
      <n-checkbox v-model:checked="faction">{{ $t('starbase.weapons.faction') }}</n-checkbox>
      <span class="muted wp-small">{{ $t('starbase.weapons.perBattery') }}</span>
    </div>
    <div v-if="comparison.length" class="wp-scroll wp-compare">
      <table class="wp-table">
        <thead>
          <tr>
            <th scope="col">{{ $t('starbase.weapons.ammo') }}</th>
            <th scope="col" class="right" :aria-sort="sort === 'dps' ? 'descending' : 'none'">
              <button type="button" @click="sort = 'dps'">
                DPS{{ sort === 'dps' ? ' ▾' : '' }}
              </button>
            </th>
            <th scope="col" class="wp-types">{{ $t('starbase.weapons.types') }}</th>
            <th scope="col" class="right">{{ $t('starbase.weapons.volley') }}</th>
            <th scope="col" class="right" :aria-sort="sort === 'range' ? 'descending' : 'none'">
              <button type="button" @click="sort = 'range'">
                {{ $t('starbase.weapons.range') }}{{ sort === 'range' ? ' ▾' : '' }}
              </button>
            </th>
            <th scope="col" class="right">{{ $t('starbase.weapons.falloff') }}</th>
            <th v-if="inPlan" scope="col"></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="{ ammo, stats } in comparison"
            :key="ammo.typeID"
            :class="{ used: ammo.typeID === inPlan?.ammo.typeID }"
          >
            <td><TypeLabel :type-id="ammo.typeID" :name="nameOf(ammo.typeID)" /></td>
            <td class="num right">{{ number(stats.dps, 1) }}</td>
            <td class="wp-types">
              <TypeBars
                compact
                :fills="shares(stats.dpsByType)"
                :labels="numbers(stats.dpsByType)"
              />
            </td>
            <td class="num right">{{ number(stats.volley) }}</td>
            <td class="num right">{{ km(stats.range) }}</td>
            <td class="num right">{{ km(stats.falloff) }}</td>
            <td v-if="inPlan">
              <span v-if="ammo.typeID === inPlan.ammo.typeID" class="muted">{{
                $t('starbase.weapons.using')
              }}</span>
              <n-button
                v-else
                size="tiny"
                :aria-label="`${$t('starbase.weapons.use')} ${nameOf(ammo.typeID)}`"
                @click="emit('change', inPlan.row.typeID, { ammo: ammo.typeID })"
                >{{ $t('starbase.weapons.use') }}</n-button
              >
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import { filterByName } from '@/shared/names/filterByName';
import { computed, ref } from 'vue';
import type { SelectOption } from 'naive-ui';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { ControlTower, StarbaseData } from '../domain/data';
import type { PlanRow } from '../domain/plan';
import { compareAmmo, weaponRows, weaponTotals, type WeaponRow } from '../domain/weapons';
import QuantityInput from './QuantityInput.vue';
import TypeBars from './TypeBars.vue';
import { useStarbase } from './useStarbase';
import { keepOnBack } from '@/shared/back/pageMemory';

const props = defineProps<{
  tower: ControlTower;
  rows: PlanRow[];
  data: StarbaseData;
  nameOf: (typeID: number) => string;
  matches: (pattern: string, item: SelectOption) => boolean;
}>();
const emit = defineEmits<{ change: [typeID: number, patch: Partial<PlanRow>] }>();
const { groupName, number } = useStarbase();

const weapons = computed(() => weaponRows(props.tower, props.rows, props.data));
const totals = computed(() => weaponTotals(weapons.value));

const shares = (values: readonly number[]): number[] => {
  const total = values.reduce((sum, value) => sum + value, 0);
  return values.map((value) => (total > 0 ? value / total : 0));
};
const numbers = (values: readonly number[]): string[] => values.map((value) => number(value));
const km = (meters: number | undefined): string =>
  meters === undefined ? '—' : `${number(meters / 1000, 1)} km`;

const option = (typeID: number): SelectOption => ({
  value: typeID,
  label: props.nameOf(typeID),
});
const ammoOptions = (item: WeaponRow): SelectOption[] =>
  compareAmmo(props.tower, item.structure, props.data).map(({ ammo, stats }) => ({
    value: ammo.typeID,
    label: `${props.nameOf(ammo.typeID)} · ${number(stats.dps)} DPS`,
  }));

/** 要对比的炮台：选过就用选的，否则用配置里的第一座，再没有就用第一种炮台 */
const batteries = computed(() => props.data.structures.filter((row) => row.weapon));
const picked = ref<number>();
const compared = computed(
  () =>
    batteries.value.find((row) => row.typeID === picked.value) ??
    weapons.value[0]?.structure ??
    batteries.value[0],
);
const inPlan = computed(() =>
  weapons.value.find((item) => item.row.typeID === compared.value?.typeID),
);
const batteryOptions = computed(() =>
  [...new Set(batteries.value.map((row) => row.groupID))].map((groupID) => ({
    type: 'group' as const,
    key: `group-${groupID}`,
    label: groupName(groupID),
    children: batteries.value
      .filter((row) => row.groupID === groupID)
      .map((row) => option(row.typeID)),
  })),
);

const faction = ref(false);
const sort = ref<'dps' | 'range'>('dps');
keepOnBack('starbase.picked', picked);
keepOnBack('starbase.faction', faction);
keepOnBack('starbase.sort', sort);
/** 不看势力弹药时，正在用的那种仍然留着 */
const comparison = computed(() => {
  if (!compared.value) return [];
  const list = compareAmmo(props.tower, compared.value, props.data).filter(
    ({ ammo }) => faction.value || !ammo.faction || ammo.typeID === inPlan.value?.ammo.typeID,
  );
  return sort.value === 'dps' ? list : list.sort((a, b) => b.stats.range - a.stats.range);
});
</script>

<style scoped>
h2,
h3 {
  margin: 0;
  font-size: var(--t-md);
}
.wp-facts {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: baseline;
  gap: var(--s1) var(--s5);
  margin: 0;
}
.wp-facts dt {
  color: var(--muted);
}
.wp-facts dd {
  margin: 0;
}
.wp-total {
  font-size: var(--t-lg);
}
.wp-scroll {
  overflow: auto;
}
.wp-compare {
  max-height: 480px;
}
.wp-table {
  width: 100%;
  border-collapse: collapse;
}
.wp-table th {
  color: var(--muted);
  font-weight: normal;
  font-size: var(--t-sm);
  text-align: left;
  white-space: nowrap;
}
.wp-compare th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--panel-sub);
}
.wp-table th,
.wp-table td {
  padding: var(--s2) var(--s3);
  border-bottom: 1px solid var(--line-soft);
}
.wp-table td:first-child {
  min-width: 160px;
}
.wp-table .right {
  text-align: right;
  white-space: nowrap;
}
.wp-table th button {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.wp-table .offline .num {
  color: var(--muted);
}
.wp-table .used {
  background: var(--panel-inset);
}
.wp-ammo {
  min-width: 230px;
}
.wp-types {
  min-width: 220px;
}
.wp-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3) var(--s5);
}
.wp-battery {
  flex: 0 1 340px;
  min-width: 0;
}
.wp-small {
  font-size: var(--t-sm);
}
</style>
