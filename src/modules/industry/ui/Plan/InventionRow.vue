<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { RouteLocationRaw } from 'vue-router';
import PriceText from '@/shared/price/PriceText.vue';
import { formatCompactPrice } from '@/shared/price/format';
import IskInput from '@/shared/price/IskInput.vue';
import { compareDecryptorOptions, type InventionOption } from '@/modules/industry/domain/plan/chain';
import type { PlanEnv } from '@/modules/industry/domain/plan/env';
import type { PricedDecryptor } from '@/modules/industry/domain/plan/optimize';
import type { InventionSource, InventionPrefs, T1ChoiceMode, T2Mode } from '@/modules/industry/domain/plan/types';
import TypeLabel from '@/shared/type/TypeLabel.vue';

/**
 * T2 产物的发明行：T2 BPC（买 | 发明 | 自动）、T1 BPC（买 | 拷贝 | 自动）、解码器（不用 / 自动 / 指定），
 * 买价可以手填，没填用合同里的；下方可展开解码器对比表（成功率、出图 ME/TE/流程、每张 / 每流程期望成本，最低的标出）。
 */
const props = defineProps<{
  source: InventionSource;
  /** 成品就是发明出来的图纸拷贝：不能改成买 */
  goal?: boolean;
  /** 现在算进计划的那种古文物 */
  usedRelic?: number;
  prefs: InventionPrefs;
  /** 没手填的价格用合同价补上的设置 */
  priced?: InventionPrefs;
  env: PlanEnv;
  decryptors: PricedDecryptor[];
  prices: ReadonlyMap<number, number>;
  nameOf: (typeID: number) => string;
  /** 带着现在的设置去发明页、复制页 */
  links?: { invention: RouteLocationRaw; copying?: RouteLocationRaw };
  /** 当前实际用到的发明方案说明（最优里选了什么） */
  chosenNote?: string;
}>();
const emit = defineEmits<{ prefs: [patch: Partial<InventionPrefs>] }>();
const i18n = useI18n();

const T2_MODES: T2Mode[] = ['buy', 'invent', 'auto'];
const T1_MODES: T1ChoiceMode[] = ['buy', 'copy', 'auto'];

const decryptorOptions = computed(() => [
  { value: 'none', label: i18n.t('plan.inv.decryptorNone') },
  { value: 'auto', label: i18n.t('plan.inv.decryptorAuto') },
  ...props.decryptors.map((entry) => ({ value: entry.decryptor.typeID, label: props.nameOf(entry.decryptor.typeID) })),
]);

const rows = computed(() => {
  const option: InventionOption = { t1: props.prefs.t1 === 'buy' ? 'buy' : 'copy', t1Price: props.prefs.t1Price ?? props.priced?.t1Price, relic: props.prefs.relic ?? props.usedRelic };
  return compareDecryptorOptions(props.env, props.source, option, props.decryptors, (typeID) => props.prices.get(typeID));
});
const wait = (price: number | undefined, label: string) => (price === undefined ? label : formatCompactPrice(price));
/** 没有选成买 */
const invents = computed(() => props.goal || props.prefs.t2 !== 'buy');
const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
const relicOptions = computed(() => [
  { value: 0, label: props.usedRelic ? i18n.t('plan.inv.relicAutoUsed', { name: props.nameOf(props.usedRelic) }) : i18n.t('plan.inv.decryptorAuto') },
  ...(props.source.relics ?? []).map((entry) => ({ value: entry.t1BlueprintTypeID, label: props.nameOf(entry.t1BlueprintTypeID) })),
]);
const relicMissing = computed(() => props.prefs.t1 !== 'buy' && !props.prices.has(props.prefs.relic ?? props.usedRelic ?? props.source.t1BlueprintTypeID));
</script>

<template>
  <div class="inv-row">
    <div v-if="!goal" class="inv-line">
      <span class="inv-label">{{ i18n.t(source.relic ? 'reverse.outcomeT3' : 'plan.inv.t2') }}</span>
      <div class="plan-seg" role="group" :aria-label="i18n.t('plan.inv.t2')">
        <button v-for="mode in T2_MODES" :key="mode" type="button" :class="{ 'is-active': prefs.t2 === mode }" :title="source.relic ? undefined : i18n.t(`plan.inv.t2Tip.${mode}`)" @click="emit('prefs', { t2: mode })">
          {{ i18n.t(`plan.inv.t2Mode.${mode}`) }}
        </button>
      </div>
      <IskInput
        v-if="prefs.t2 !== 'invent'"
        :value="prefs.t2Price"
        :precision="0"
        size="tiny"
        clearable
        :placeholder="wait(priced?.t2Price, i18n.t(source.relic ? 'reverse.outcomeT3' : 'plan.inv.t2Price'))"
        :title="i18n.t('plan.bp.priceTip')"
        style="width: 160px"
        @update:value="(v: number | null) => emit('prefs', { t2Price: v ?? undefined })"
      />
    </div>
    <div v-if="invents && source.relics" class="inv-line">
      <span class="inv-label">{{ i18n.t('reverse.relic') }}</span>
      <n-select :value="prefs.relic ?? 0" :options="relicOptions" size="tiny" class="inv-relic" style="min-width: 200px; max-width: 320px" @update:value="(v: number) => emit('prefs', { relic: v || undefined })" />
      <div class="plan-seg" role="group" :aria-label="i18n.t('reverse.relicPrice')">
        <button type="button" :class="{ 'is-active': prefs.t1 !== 'buy' }" @click="emit('prefs', { t1: 'auto' })">{{ i18n.t('reverse.priceMarket') }}</button>
        <button type="button" :class="{ 'is-active': prefs.t1 === 'buy' }" @click="emit('prefs', { t1: 'buy' })">{{ i18n.t('reverse.priceManual') }}</button>
      </div>
      <IskInput
        v-if="prefs.t1 === 'buy'"
        :value="prefs.t1Price"
        :precision="0"
        size="tiny"
        clearable
        :placeholder="i18n.t('reverse.relicPriceInput')"
        style="width: 160px"
        @update:value="(v: number | null) => emit('prefs', { t1Price: v ?? undefined })"
      />
    </div>
    <p v-if="invents && source.relics && relicMissing" class="bp-note bp-warn inv-note">{{ i18n.t('plan.inv.noRelicPrice') }}</p>
    <div v-if="invents && !source.relic" class="inv-line">
      <span class="inv-label">{{ i18n.t('plan.inv.t1') }}</span>
      <div class="plan-seg" role="group" :aria-label="i18n.t('plan.inv.t1')">
        <button v-for="mode in T1_MODES" :key="mode" type="button" :class="{ 'is-active': prefs.t1 === mode }" :title="i18n.t(`plan.inv.t1Tip.${mode}`)" @click="emit('prefs', { t1: mode })">
          {{ i18n.t(`plan.inv.t1Mode.${mode}`) }}
        </button>
      </div>
      <IskInput
        v-if="prefs.t1 !== 'copy'"
        :value="prefs.t1Price"
        :precision="0"
        size="tiny"
        clearable
        :placeholder="wait(priced?.t1Price, i18n.t('plan.inv.t1Price'))"
        :title="i18n.t('plan.bp.priceTip')"
        style="width: 160px"
        @update:value="(v: number | null) => emit('prefs', { t1Price: v ?? undefined })"
      />
      <router-link v-if="links?.copying && prefs.t1 !== 'buy'" :to="links.copying">{{ i18n.t('plan.choice.openCopying') }}</router-link>
    </div>
    <div v-if="invents" class="inv-line">
      <span class="inv-label">{{ i18n.t('plan.inv.decryptor') }}</span>
      <n-select :value="prefs.decryptor" :options="decryptorOptions" size="tiny" style="min-width: 200px; max-width: 280px" @update:value="(v: 'none' | 'auto' | number) => emit('prefs', { decryptor: v })" />
      <router-link v-if="links" :to="links.invention">{{ i18n.t(source.relic ? 'plan.choice.openReverse' : 'plan.choice.openInvention') }}</router-link>
    </div>
    <p v-if="chosenNote" class="bp-note inv-note">{{ chosenNote }}</p>

    <details v-if="invents && decryptors.length" class="inv-compare">
      <summary>{{ i18n.t('plan.inv.compare') }}</summary>
      <div class="inv-table-wrap">
        <table class="bp-table inv-table">
          <thead>
            <tr>
              <th>{{ i18n.t('plan.inv.decryptor') }}</th>
              <th class="num">{{ i18n.t('plan.inv.chance') }}</th>
              <th class="num">{{ i18n.t('plan.inv.runs') }}</th>
              <th class="num">ME</th>
              <th class="num">TE</th>
              <th class="num">{{ i18n.t('plan.inv.perBpc') }}</th>
              <th class="num">{{ i18n.t('plan.inv.perRun') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.decryptor?.typeID ?? 0" :class="{ 'is-best': row.best }">
              <td>
                <TypeLabel v-if="row.decryptor" :type-id="row.decryptor.typeID" :name="nameOf(row.decryptor.typeID)" :icon="false" />
                <template v-else>{{ i18n.t('plan.inv.decryptorNone') }}</template>
              </td>
              <td class="num">{{ pct(row.probability) }}</td>
              <td class="num">{{ row.runs }}</td>
              <td class="num">{{ row.me }}</td>
              <td class="num">{{ row.te }}</td>
              <td class="num"><PriceText v-if="row.expectedPerBpc !== undefined" :value="row.expectedPerBpc" compact /><template v-else>—</template></td>
              <td class="num">
                <PriceText v-if="row.expectedPerRun !== undefined" :value="row.expectedPerRun" compact />
                <template v-else>—</template>
                <em v-if="row.best" class="inv-best">{{ i18n.t('plan.inv.best') }}</em>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="bp-note">{{ $t('help.calc') }}<HelpHint :label="$t('help.calc')">{{ i18n.t(source.relic ? 'plan.inv.compareNoteRelic' : 'plan.inv.compareNote') }}</HelpHint></p>
    </details>
  </div>
</template>

<style scoped>
.inv-row {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  padding: var(--s2) var(--s3);
  background: var(--panel-2, rgba(255, 255, 255, 0.03));
  border-left: 2px solid var(--accent);
  font-size: var(--t-sm);
}
.inv-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
}
.inv-label {
  min-width: 78px;
  color: var(--muted);
}
.plan-seg {
  display: inline-flex;
  border: 1px solid var(--line);
  border-radius: 4px;
  overflow: hidden;
}
.plan-seg button {
  padding: 2px 10px;
  border: 0;
  border-right: 1px solid var(--line);
  background: none;
  color: var(--muted);
  font: inherit;
  cursor: pointer;
}
.plan-seg button:last-child {
  border-right: 0;
}
.plan-seg button.is-active {
  background: var(--accent-soft);
  color: var(--text);
}
.inv-note {
  margin: 0;
}
.inv-compare summary {
  cursor: pointer;
  color: var(--muted);
}
.inv-table-wrap {
  overflow-x: auto;
}
.inv-table th,
.inv-table td {
  white-space: nowrap;
}
.inv-table tr.is-best td {
  color: var(--ok);
}
.inv-best {
  margin-left: var(--s2);
  font-style: normal;
  font-size: 0.8em;
}
</style>
