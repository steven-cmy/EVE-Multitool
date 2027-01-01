<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
/** 怎么省：每项成本下面列出更便宜的换法，每一处都整份计划重算过 */
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import BusyArea from '@/shared/settled/BusyArea.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { COST_KINDS } from '@/modules/industry/domain/plan/breakdown';
import { savingSpot, targetLine, type Saving, type SavingChange, type SavingsResult } from '@/modules/industry/domain/plan/savings';
import { useCostOrder } from '@/modules/industry/store/useCostOrder';
import type { usePlan } from '@/modules/industry/store/usePlan';
import { keepOnBack } from '@/shared/back/pageMemory';

const props = defineProps<{ data: ReturnType<typeof usePlan>; nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const { data } = props;
data.need('savingsInput');
data.refinery.saving.value = true;
onBeforeUnmount(() => (data.refinery.saving.value = false));

/** 重算时留着上一次的；换了计划就不留 */
const result = shallowRef<SavingsResult>();
watch(data.savings.result, (next) => next && (result.value = next), { immediate: true });
watch(data.planId, () => (result.value = undefined));
const busy = computed(() => data.busy.value || data.savings.searching.value || data.savings.found.value !== data.savingsInput.value);
/** 成本不全时没法比 */
const unknown = computed(() => !data.busy.value && !data.savingsInput.value);

const { arrange } = useCostOrder();
const sections = computed(() =>
  arrange((data.steps.value?.steps ?? []).filter((step) => (COST_KINDS as readonly string[]).includes(step.key) && step.cost !== 0)).map((step) => ({
    ...step,
    rows: (result.value?.rows ?? []).filter((row) => row.kind === step.key),
  })),
);
/** 每项先列省得最多的几处 */
const LIMIT = 8;
const open = ref<ReadonlySet<string>>(new Set());
keepOnBack('plan.savings', open);
const toggle = (key: string) => {
  const next = new Set(open.value);
  if (!next.delete(key)) next.add(key);
  open.value = next;
};
const together = computed(() => result.value?.together);
/** 全部采用以后，离保本线或目标成本线多远；正数是超出 */
const after = computed(() => {
  const steps = data.steps.value;
  if (!steps || !together.value?.changes.length || !Number.isFinite(steps.gross)) return undefined;
  const margin = data.store.state.targetMargin;
  const over = steps.steps.reduce((sum, step) => sum + step.cost, 0) - together.value.saved - (margin === undefined ? steps.gross : targetLine(steps, margin));
  return { over: Math.abs(over), text: i18n.t(`plan.cost.${over > 0 ? (margin === undefined ? 'over' : 'overTarget') : margin === undefined ? 'left' : 'leftTarget'}`), bad: over > 0 };
});

const action = (change: SavingChange): string => {
  const t = (key: string, params: Record<string, unknown> = {}) => i18n.t(`plan.cost.save.${key}`, params);
  switch (change.kind) {
    case 'method':
      return change.method === 'buy' ? t('buy') : change.also.length ? t('buildAlso', { n: change.also.length }) : t('build');
    case 'decryptor':
      return t(change.decryptor === 'none' ? 'noDecryptor' : 'decryptor');
    case 't1':
      return t(change.t1 === 'buy' ? 't1Buy' : 't1Copy');
    case 't2':
      return t(change.t2 === 'buy' ? 't2Buy' : 't2Invent');
    case 'copy':
      return t(change.way === 'copy' ? 'copyOwn' : 'copyBuy');
    default:
      return t('refining');
  }
};
const also = (change: SavingChange) => (change.kind === 'method' && change.also.length ? change.also.map(props.nameOf).join(i18n.t('plan.process.comma')) : undefined);
const changed = (row: Saving) => COST_KINDS.filter((kind) => Math.abs(row.less[kind]) >= 1);
</script>

<template>
  <section class="plan-savings">
    <h3>{{ i18n.t('plan.cost.save.title') }}</h3>
    <p v-if="unknown" class="bp-note">{{ i18n.t('plan.cost.save.unknown') }}</p>
    <BusyArea v-else :busy="busy">
      <div v-if="together && together.changes.length > 1" class="plan-savings-all">
        <span>{{ i18n.t('plan.cost.save.together', { n: together.changes.length }) }} <strong><PriceText inline compact currency="" :value="together.saved" /></strong></span>
        <span v-if="after" :class="after.bad ? 'is-over' : 'is-left'">{{ i18n.t('plan.cost.save.after') }} {{ after.text }} <strong><PriceText inline compact currency="" :value="after.over" /></strong></span>
        <n-button size="small" type="primary" :disabled="busy" @click="data.adoptSavings(together.changes)">{{ i18n.t('plan.cost.save.applyAll') }}</n-button>
      </div>
      <div v-for="section in sections" :key="section.key" class="plan-savings-item">
        <h4>{{ i18n.t(`plan.cost.kind.${section.key}`) }} <PriceText inline compact currency="" :value="section.cost" /></h4>
        <ul v-if="section.rows.length">
          <li v-for="row in open.has(section.key) ? section.rows : section.rows.slice(0, LIMIT)" :key="savingSpot(row.change)">
            <div class="plan-savings-how">
              <strong v-if="row.change.kind === 'refining'">{{ i18n.t('plan.cost.save.refiningName') }}</strong>
              <TypeLabel v-else :type-id="row.change.typeID" :name="nameOf(row.change.typeID)" />
              <span :title="also(row.change)">{{ action(row.change) }}</span>
              <TypeLabel v-if="row.change.kind === 'decryptor' && row.change.decryptor !== 'none'" :type-id="row.change.decryptor" :name="nameOf(row.change.decryptor)" />
            </div>
            <div class="plan-savings-parts">
              <span v-for="kind in changed(row)" :key="kind">{{ i18n.t(`plan.cost.kind.${kind}`) }} {{ row.less[kind] > 0 ? '−' : '+' }}<PriceText inline compact currency="" :value="Math.abs(row.less[kind])" /></span>
            </div>
            <span class="num is-left"><strong>−<PriceText inline compact currency="" :value="row.saved" /></strong></span>
            <n-button size="tiny" :disabled="busy" @click="data.adoptSavings([row.change])">{{ i18n.t('plan.cost.save.apply') }}</n-button>
          </li>
        </ul>
        <n-button v-if="section.rows.length > LIMIT" size="tiny" quaternary @click="toggle(section.key)">{{ open.has(section.key) ? i18n.t('plan.cost.less') : i18n.t('plan.cost.more', { n: section.rows.length - LIMIT }) }}</n-button>
        <p v-if="result && !section.rows.length" class="bp-note">{{ i18n.t('plan.cost.save.none') }}</p>
      </div>
      <p class="bp-note">{{ $t('help.calc') }}<HelpHint :label="$t('help.calc')"><p v-if="result?.rows.length">{{ i18n.t('plan.cost.save.alone') }}</p><p>{{ i18n.t('plan.cost.save.scope') }}</p></HelpHint></p>
    </BusyArea>
  </section>
</template>

<style scoped>
.plan-savings {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
  font-size: var(--t-sm);
}
h3 {
  margin: 0;
  font-size: var(--t-md);
}
h4 {
  margin: 0;
  font-size: var(--t-sm);
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.plan-savings-all {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s1) var(--s4);
}
.plan-savings-item {
  padding-top: var(--s2);
  border-top: 1px solid var(--line);
}
.plan-savings-item li {
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 3fr) 90px auto;
  gap: var(--s1) var(--s3);
  align-items: center;
  min-height: 34px;
}
.plan-savings-how,
.plan-savings-parts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px var(--s2);
  min-width: 0;
}
.plan-savings-parts {
  color: var(--muted);
}
.num {
  text-align: right;
  white-space: nowrap;
}
.is-left strong {
  color: var(--ok);
}
.is-over strong {
  color: var(--danger);
}
@media (max-width: 900px) {
  .plan-savings-item li {
    grid-template-columns: minmax(0, 1fr) auto auto;
    padding-block: var(--s2);
  }
  .plan-savings-how {
    grid-column: 1 / -1;
  }
}
</style>
