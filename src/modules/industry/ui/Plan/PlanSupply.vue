<script setup lang="ts">
/** 自己提供的材料：行星开发能产的列在这里，其余在购物清单里标为自产 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { newSelfSource, supplyRequestQuery, supplyTotals } from '@/modules/industry/domain/plan/supply';
import type { SelfSource, SupplyTool } from '@/modules/industry/domain/plan/types';
import type { usePlan } from '@/modules/industry/store/usePlan';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';

const props = defineProps<{ data: ReturnType<typeof usePlan>; nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const { store, supplies } = props.data;

const rows = computed(() => {
  const plan = props.data.plan.value;
  if (!plan) return [];
  return [...plan.leaves]
    .map(([typeID, need]) => ({ typeID, need, self: plan.nodes.get(typeID)?.self, tool: supplies.value.get(typeID) }))
    .filter((row) => row.tool || row.self)
    .sort((a, b) => Number(!!b.self) - Number(!!a.self) || a.typeID - b.typeID);
});
const totals = computed(() => (props.data.plan.value ? supplyTotals(props.data.plan.value, props.data.refining.value) : undefined));
const whole = (value: number) => value.toLocaleString(i18n.locale.value, { maximumFractionDigits: 0 });
const patch = (typeID: number, change: Partial<SelfSource>) => store.setSelfSource(typeID, { ...(store.state.selfSources[typeID] ?? newSelfSource()), ...change });
const minedOres = computed(() => props.data.refining.value?.ores.filter((ore) => ore.mined).length ?? 0);
const toolLink = (tool: SupplyTool, typeID: number, need: number) => ({ name: tool, query: supplyRequestQuery({ typeID, need, plan: store.activeId ?? '' }) });
const basisOptions = computed(() => [
  { value: 'market', label: i18n.t('plan.supply.market') },
  { value: 'manual', label: i18n.t('plan.supply.manual') },
]);
</script>

<template>
  <section class="bp-card">
    <h3>{{ i18n.t('plan.supply.title') }}</h3>
    <p class="bp-note">{{ i18n.t('plan.supply.note') }}</p>
    <p v-if="minedOres" class="bp-note">{{ i18n.t('plan.supply.ores', { n: minedOres }) }}</p>
    <p v-if="!rows.length && !minedOres" class="bp-note">{{ i18n.t('plan.supply.empty') }}</p>
    <template v-else>
      <dl v-if="totals" class="plan-supply-totals">
        <div>
          <dt>{{ i18n.t('plan.supply.value') }}</dt>
          <dd><PriceText v-if="Number.isFinite(totals.value)" inline compact :value="totals.value" /><template v-else>—</template></dd>
        </div>
        <div>
          <dt>{{ i18n.t('plan.supply.spend') }}</dt>
          <dd><PriceText v-if="totals.spend !== undefined" inline compact :value="totals.spend" /><template v-else>—</template></dd>
        </div>
      </dl>
      <ul class="plan-supply-list">
        <li v-for="row in rows" :key="row.typeID">
          <div class="plan-supply-head">
            <n-switch
              size="small"
              :value="!!row.self"
              :aria-label="i18n.t('plan.supply.own', { name: nameOf(row.typeID) })"
              @update:value="(on: boolean) => store.setSelfSource(row.typeID, on ? newSelfSource(row.tool) : undefined)"
            />
            <TypeLabel :type-id="row.typeID" :name="nameOf(row.typeID)" />
            <span class="num">× {{ whole(row.need) }}</span>
            <!-- 行星原材料在上面按产物打开 -->
            <router-link v-if="row.tool === 'mining'" :to="toolLink(row.tool, row.typeID, row.need)" class="plan-supply-link">{{ i18n.t(`plan.supply.open.${row.tool}`) }}</router-link>
          </div>
          <div v-if="row.self" class="bp-row">
            <label class="bp-field">
              <span>{{ i18n.t('plan.supply.basis') }}</span>
              <n-select
                size="small"
                class="plan-supply-basis"
                :value="row.self.market ? 'market' : 'manual'"
                :options="basisOptions"
                @update:value="(value: string) => patch(row.typeID, { market: value === 'market' })"
              />
            </label>
            <label class="bp-field">
              <span>{{ i18n.t('plan.shopping.selfCost') }}</span>
              <n-input-number
                size="small"
                :value="Number.isFinite(row.self.unitCost) ? Math.round(row.self.unitCost * 100) / 100 : null"
                :min="0"
                :show-button="false"
                :disabled="row.self.market"
                placeholder="—"
                @update:value="(value: number | null) => patch(row.typeID, { unitCost: value ?? 0 })"
              />
            </label>
            <label class="bp-field">
              <span>{{ i18n.t('plan.shopping.selfRate') }}</span>
              <n-input-number
                size="small"
                :value="row.self.perHour ? Math.round(row.self.perHour * 100) / 100 : null"
                :min="0"
                :show-button="false"
                :placeholder="i18n.t('plan.supply.noRate')"
                @update:value="(value: number | null) => patch(row.typeID, { perHour: value ?? 0, planets: undefined })"
              />
            </label>
            <span class="bp-note plan-supply-time">
              <template v-if="row.self.perHour > 0">{{ i18n.t('plan.supply.time', { time: formatJobDuration(Math.round((row.need / row.self.perHour) * 3600)) }) }}</template>
              <template v-if="row.self.planets"> · {{ i18n.t('plan.supply.planets', { n: row.self.planets }) }}</template>
              <template v-if="row.self.spend !== undefined"> · {{ i18n.t('plan.supply.spend') }} <PriceText inline compact :value="row.self.spend * row.need" /></template>
            </span>
          </div>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.plan-supply-totals {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: var(--s3);
  margin: 0;
}
.plan-supply-totals dt {
  font-size: var(--t-sm);
  color: var(--muted);
}
.plan-supply-totals dd {
  margin: 0;
  font-size: var(--t-lg);
}
.plan-supply-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.plan-supply-list li {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s3) 0;
  border-top: 1px solid var(--line);
}
.plan-supply-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2) var(--s3);
}
.plan-supply-link {
  margin-left: auto;
  font-size: var(--t-sm);
}
.plan-supply-basis {
  width: 220px;
}
.plan-supply-time {
  align-self: flex-end;
}
</style>
