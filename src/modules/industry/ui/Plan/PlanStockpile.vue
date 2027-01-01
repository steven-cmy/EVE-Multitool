<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
/** 囤货：在哪里、有什么、当初花了多少、现在卖掉值多少；这份计划要不要先用它 */
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { SdeSearchRow } from '@/core/sde';
import { pileTotal, unitCostOf, type PileItem } from '@/modules/industry/domain/plan/stockpile';
import { useBlueprintTable } from '@/modules/industry/store/useBlueprintTable';
import type { usePlan } from '@/modules/industry/store/usePlan';
import SystemSelect from '@/shared/market/SystemSelect.vue';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import TypePicker from '@/shared/type/TypePicker.vue';
import IskInput from '@/shared/price/IskInput.vue';
import { useSystemNames } from './useSystemNames';

const props = defineProps<{ data: ReturnType<typeof usePlan>; nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const { store, stockpile, pilePlace } = props.data;
const systemName = useSystemNames(() => [pilePlace.value, ...stockpile.items.map((item) => item.place)]);

const used = computed(() => (props.data.pile.value ? pileTotal(props.data.pile.value) : new Map<number, number>()));
/** 现在卖掉到手多少，已扣税费 */
const sellShare = computed(() => 1 - props.data.fees.rates.value.salesTax - (props.data.fees.brokerApplies.value ? props.data.fees.rates.value.brokerFee : 0));
const rows = computed(() =>
  stockpile.items
    .filter((item) => item.place === pilePlace.value)
    .map((item) => {
      const price = props.data.productPrices.value.get(item.typeID);
      const sell = price === undefined ? Number.NaN : price * sellShare.value * item.quantity;
      return { item, unit: unitCostOf(item), sell, gain: sell - (item.cost ?? Number.NaN), used: used.value.get(item.typeID) ?? 0 };
    })
    .sort((a, b) => props.nameOf(a.item.typeID).localeCompare(props.nameOf(b.item.typeID))),
);
const totals = computed(() => ({
  cost: rows.value.reduce((sum, row) => sum + (row.item.cost ?? Number.NaN), 0),
  sell: rows.value.reduce((sum, row) => sum + row.sell, 0),
}));
/** 别的地点也有囤货 */
const elsewhere = computed(() => {
  const places = new Map<number, number>();
  for (const item of stockpile.items) if (item.place !== pilePlace.value) places.set(item.place, (places.get(item.place) ?? 0) + 1);
  return [...places].map(([place, count]) => ({ place, count }));
});

/** 登录角色的资产比记录的少：记录可能过时了 */
const mismatched = computed(() => {
  const assets = props.data.owned.assetStock.value;
  if (!assets) return [];
  const recorded = new Map<number, number>();
  for (const item of stockpile.items) recorded.set(item.typeID, (recorded.get(item.typeID) ?? 0) + item.quantity);
  return [...recorded].filter(([typeID, quantity]) => (assets[typeID] ?? 0) < quantity).map(([typeID, quantity]) => ({ typeID, quantity, seen: assets[typeID] ?? 0 }));
});

const setQuantity = (item: PileItem, quantity: number | null) => {
  if (quantity === null || quantity < 1) return;
  void stockpile.set({ ...item, quantity, cost: item.cost === undefined ? undefined : (item.cost * quantity) / item.quantity });
};
const setUnit = (item: PileItem, unit: number | null) => void stockpile.set({ ...item, cost: unit === null ? undefined : unit * item.quantity });
const remove = (item: PileItem) => void stockpile.set({ ...item, quantity: 0 });

// ---- 手动加一条 ----
const { map: blueprints } = useBlueprintTable();
const pending = ref<number | null>(null);
const quantity = ref<number | null>(1);
const unit = ref<number | null>(null);
const pickable = (row: SdeSearchRow) => !blueprints.value.has(row[0]);
const add = () => {
  if (!pending.value || !quantity.value) return;
  void stockpile.put([{ place: pilePlace.value, typeID: pending.value, quantity: quantity.value, cost: unit.value === null ? undefined : unit.value * quantity.value }]);
  pending.value = null;
  unit.value = null;
  quantity.value = 1;
};
const known = (value: number) => Number.isFinite(value);
</script>

<template>
  <div class="bp-body">
    <section class="bp-card">
      <h3>{{ i18n.t('plan.pile.title') }}<HelpHint :label="$t('help.about')">{{ i18n.t('plan.pile.note') }}</HelpHint></h3>
      <div class="bp-row">
        <div class="bp-field">
          <span>{{ i18n.t('plan.pile.place') }}</span>
          <div class="plan-pile-place">
            <SystemSelect :model-value="pilePlace" :aria-label="i18n.t('plan.pile.place')" @update:model-value="(id: number) => store.setPilePlace(id)" />
            <n-button v-if="store.state.stock.pilePlace" size="small" quaternary @click="store.setPilePlace(undefined)">{{ i18n.t('plan.pile.follow') }}</n-button>
          </div>
        </div>
        <label class="bp-field">
          <span>{{ i18n.t('plan.pile.use') }}</span>
          <n-switch :value="store.state.stock.usePile" size="small" @update:value="(v: boolean) => store.setUsePile(v)" />
        </label>
      </div>
      <p v-if="data.run.value" class="bp-note">{{ i18n.t('plan.pile.running') }}</p>
      <p v-if="elsewhere.length" class="bp-note plan-pile-else">
        {{ i18n.t('plan.pile.elsewhere') }}
        <n-button v-for="entry in elsewhere" :key="entry.place" size="tiny" @click="store.setPilePlace(entry.place)">{{
          i18n.t('plan.pile.kinds', { place: systemName(entry.place), n: entry.count })
        }}</n-button>
      </p>
      <n-alert v-if="stockpile.failed" type="error" :bordered="false">{{ i18n.t('plan.pile.failed') }}</n-alert>
      <n-alert v-if="mismatched.length" type="warning" :bordered="false">
        {{ i18n.t('plan.pile.mismatch') }}
        <ul class="bp-list">
          <li v-for="entry in mismatched" :key="entry.typeID">
            {{ i18n.t('plan.pile.mismatchItem', { name: nameOf(entry.typeID), n: entry.quantity.toLocaleString(), seen: entry.seen.toLocaleString() }) }}
          </li>
        </ul>
      </n-alert>

      <p v-if="!rows.length" class="bp-note">{{ i18n.t('plan.pile.empty', { place: systemName(pilePlace) }) }}</p>
      <template v-else>
        <div class="bp-table-wrap">
          <table class="bp-table">
            <thead>
              <tr>
                <th>{{ i18n.t('plan.pile.item') }}</th>
                <th class="num">{{ i18n.t('plan.pile.quantity') }}</th>
                <th class="num">{{ i18n.t('plan.pile.unit') }}</th>
                <th class="num">{{ i18n.t('plan.pile.cost') }}</th>
                <th class="num">{{ i18n.t('plan.pile.sell') }}</th>
                <th class="num">{{ i18n.t('plan.pile.gain') }}</th>
                <th class="num">{{ i18n.t('plan.pile.used') }}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows" :key="row.item.typeID">
                <td><TypeLabel :type-id="row.item.typeID" :name="nameOf(row.item.typeID)" /></td>
                <td class="num">
                  <n-input-number :value="row.item.quantity" :min="1" :precision="0" :show-button="false" size="tiny" style="width: 100px" :aria-label="i18n.t('plan.pile.quantity')" @update:value="(v: number | null) => setQuantity(row.item, v)" />
                </td>
                <td class="num">
                  <IskInput
                    :value="row.unit"
                    size="tiny"
                    clearable
                    style="width: 160px"
                    :placeholder="i18n.t('plan.pile.unknown')"
                    :label="i18n.t('plan.pile.unit')"
                    @update:value="(v: number | null) => setUnit(row.item, v)"
                  />
                </td>
                <td class="num"><PriceText v-if="row.item.cost !== undefined" inline compact :value="row.item.cost" /><template v-else>—</template></td>
                <td class="num"><PriceText v-if="known(row.sell)" inline compact :value="row.sell" /><template v-else>—</template></td>
                <td class="num">
                  <span v-if="known(row.gain)" :class="row.gain < 0 ? 'is-bad' : 'is-good'">{{ row.gain < 0 ? '−' : '+' }}<PriceText inline compact :value="Math.abs(row.gain)" /></span>
                  <template v-else>—</template>
                </td>
                <td class="num">{{ row.used ? row.used.toLocaleString() : '—' }}</td>
                <td><n-button size="tiny" quaternary :aria-label="i18n.t('plan.add.remove')" @click="remove(row.item)">✕</n-button></td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td colspan="3">{{ i18n.t('plan.pile.total') }}</td>
                <td class="num"><PriceText v-if="known(totals.cost)" inline compact :value="totals.cost" /><template v-else>—</template></td>
                <td class="num"><PriceText v-if="known(totals.sell)" inline compact :value="totals.sell" /><template v-else>—</template></td>
                <td colspan="3" />
              </tr>
            </tfoot>
          </table>
        </div>
        <p class="bp-note">{{ $t('help.calc') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.pile.sellNote') }}</HelpHint></p>
      </template>

      <details>
        <summary class="bp-note">{{ i18n.t('plan.pile.manual') }}</summary>
        <div class="bp-row plan-pile-add">
          <label class="bp-field plan-pile-picker">
            <span>{{ i18n.t('plan.pile.item') }}</span>
            <TypePicker :value="pending" :placeholder="i18n.t('plan.pile.pick')" :filter="pickable" :limit="400" @select="(row: SdeSearchRow) => (pending = row[0])" />
          </label>
          <label class="bp-field">
            <span>{{ i18n.t('plan.pile.quantity') }}</span>
            <n-input-number v-model:value="quantity" :min="1" :precision="0" size="small" style="width: 120px" />
          </label>
          <label class="bp-field">
            <span>{{ i18n.t('plan.pile.unit') }}</span>
            <IskInput v-model:value="unit" style="width: 180px" :placeholder="i18n.t('plan.pile.unknown')" />
          </label>
          <n-button size="small" type="primary" :disabled="!pending || !quantity" @click="add">{{ i18n.t('plan.lib.add') }}</n-button>
        </div>
      </details>
    </section>
  </div>
</template>

<style scoped>
.plan-pile-place,
.plan-pile-else {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
}
.plan-pile-add {
  margin-top: var(--s2);
}
.plan-pile-picker {
  flex: 1 1 240px;
  max-width: 380px;
}
summary {
  cursor: pointer;
}
.num :deep(.n-input-number) {
  margin-left: auto;
}
.is-good {
  color: var(--ok);
}
.is-bad {
  color: var(--warn);
}
</style>
