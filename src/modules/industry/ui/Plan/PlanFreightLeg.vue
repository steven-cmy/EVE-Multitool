<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { estimateLeg, legLoss, type FreightLeg, type FreightMode, type LegEstimate, type LegSettings } from '@/modules/industry/domain/plan/freight';
import { fromTemplate, offerOf, type FreightTemplate } from '@/modules/industry/domain/plan/freightRoute';
import { laterJobs } from '@/modules/industry/domain/plan/gantt';
import { flightOf, HAULERS } from '@/modules/industry/domain/plan/travel';
import { copyText } from '@/modules/industry/store/copyText';
import type { usePlan } from '@/modules/industry/store/usePlan';
import { formatJobDuration } from '@/modules/industry/ui/format';
import { mapRouteLocation } from '@/shared/route/routePlan';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';

/** 一段路：几种运法并排比较，选中的那种在下面填细节；再往下是没送到会怎样，和这段路的运输清单 */
const props = defineProps<{
  leg: FreightLeg;
  data: ReturnType<typeof usePlan>;
  nameOf: (typeID: number) => string;
  templates: FreightTemplate[];
  active: boolean;
}>();
const emit = defineEmits<{ template: [template: FreightTemplate]; forget: [name: string] }>();
const i18n = useI18n();
const { store, freightData } = props.data;

const root = ref<HTMLElement>();
onMounted(() => props.active && root.value?.scrollIntoView({ block: 'center' }));

const settings = computed(() => props.leg.settings);
const context = computed(() => freightData.contexts.value.get(props.leg.key) ?? {});
const patch = (value: Partial<LegSettings>) => store.setLeg(props.leg.key, value);
const terms = (value: Partial<LegSettings['courier']>) => patch({ courier: { ...settings.value.courier, ...value } });
const whole = (value: number) => value.toLocaleString(i18n.locale.value, { maximumFractionDigits: 0 });
const system = (id: number) => freightData.systemName(id);

// ---- 几种运法 ----
const unpriced = computed(() => {
  const { quote, perM3, collateralPercent } = settings.value.courier;
  return quote === undefined && !perM3 && !collateralPercent;
});
const lossOf = (estimate: LegEstimate) => legLoss({ ...props.leg, estimate }, props.data.plan.value!, props.data.costs.value?.landed);
const rows = computed(() =>
  (['self', 'jump', 'courier'] as const).map((mode) => {
    const estimate = estimateLeg(settings.value, mode, props.leg.load, context.value);
    const cost = mode === 'courier' && unpriced.value ? Number.NaN : estimate.cost;
    return {
      mode,
      estimate,
      cost,
      perM3: cost / props.leg.load.volume,
      loss: lossOf(estimate).net,
      why: [
        ...(mode === 'courier' && unpriced.value ? [i18n.t('plan.freight.unpriced')] : []),
        ...estimate.issues.map((issue) => i18n.t(`plan.freight.issue.${issue}`)),
      ].join(' '),
    };
  }),
);
const current = computed(() => rows.value.find((row) => row.mode === settings.value.mode));
const pick = (mode: FreightMode) => patch({ mode });
const time = (seconds: number | undefined) => (seconds === undefined ? '—' : formatJobDuration(seconds));

// ---- 船和路线 ----
const jumping = computed(() => settings.value.mode === 'jump');
const shipID = computed(() => (jumping.value ? settings.value.jumpShipTypeID : settings.value.shipTypeID));
const shipOptions = computed(() => {
  const listed = HAULERS.filter((entry) => entry.jump === jumping.value).map((entry) => entry.typeID);
  return [...new Set([...listed, shipID.value])].map((value) => ({ value, label: props.nameOf(value) }));
});
const setShip = (typeID: number) => patch({ [jumping.value ? 'jumpShipTypeID' : 'shipTypeID']: typeID, capacity: undefined });
const path = computed(() => context.value.jumpPath);
/** 带上算过技能的对齐时间，星图上的用时才和这里一样 */
const align = computed(() => {
  const ship = jumping.value ? context.value.jumpShip : context.value.ship;
  return ship && flightOf(ship).align;
});
const mapLink = computed(() =>
  mapRouteLocation(offerOf(props.leg, settings.value, jumping.value ? 'jump' : 'route', path.value?.landing, freightData.jumpSkill.value, align.value), {
    use: 'industry-plan',
    key: props.leg.key,
  }),
);

// ---- 万一没送到 ----
const loss = computed(() => (current.value ? lossOf(current.value.estimate) : undefined));
const stopped = computed(() => {
  const gantt = props.data.gantt.value;
  const waiting = gantt?.legs.find((entry) => entry.key === props.leg.key)?.waiting ?? [];
  const keys = gantt ? [...laterJobs(gantt.links, waiting)] : [];
  const names = [...new Set(keys.map((key) => props.nameOf(gantt!.bars.get(key)!.job.typeID)))];
  return { count: keys.length, names: names.length > 4 ? `${names.slice(0, 4).join(', ')}…` : names.join(', ') };
});

// ---- 运输清单 ----
const cargo = computed(() => {
  const prices = props.leg.kind === 'out' ? props.data.salePrices.value : props.data.materialPrices.value;
  return [...props.leg.items]
    .map(([typeID, quantity]) => ({
      typeID,
      quantity: Math.ceil(quantity - 1e-6),
      volume: quantity * (freightData.volumes.value.get(typeID) ?? Number.NaN),
      value: quantity * (prices.get(typeID) ?? Number.NaN),
    }))
    .sort((a, b) => (b.volume || 0) - (a.volume || 0));
});
const copied = ref(false);
const copy = async () => {
  copied.value = await copyText(cargo.value.map((item) => `${props.nameOf(item.typeID)}\t${item.quantity}`).join('\n'));
  setTimeout(() => (copied.value = false), 2000);
};

// ---- 模板 ----
const naming = ref('');
const chosen = ref<string | null>(null);
const applyTemplate = (name: string | null) => {
  chosen.value = name;
  const template = props.templates.find((entry) => entry.name === name);
  if (template) patch(fromTemplate(template, props.leg));
};
const keepTemplate = () => {
  const name = naming.value.trim();
  if (!name) return;
  emit('template', { name, from: props.leg.from, to: props.leg.to, settings: settings.value });
  chosen.value = name;
  naming.value = '';
};
const forget = () => {
  if (chosen.value) emit('forget', chosen.value);
  chosen.value = null;
};
</script>

<template>
  <section ref="root" class="bp-card plan-leg" :class="{ 'is-active': active }">
    <h3>
      <span class="plan-leg-kind">{{ i18n.t(`plan.freight.kind.${leg.kind}`) }}</span>
      {{ system(leg.from) }} → {{ system(leg.to) }}
    </h3>
    <p class="plan-leg-load">
      <span>{{ i18n.t('plan.freight.volume') }} <b class="num">{{ Number.isFinite(leg.load.volume) ? `${whole(leg.load.volume)} m³` : '—' }}</b></span>
      <span
        >{{ i18n.t('plan.freight.value') }}
        <b><PriceText v-if="Number.isFinite(leg.load.value)" inline compact :value="leg.load.value" /><template v-else>—</template></b></span
      >
      <span>{{ i18n.t('plan.freight.items', { n: leg.items.size }) }}</span>
    </p>

    <div class="bp-table-wrap">
      <table class="bp-table plan-leg-modes">
        <thead>
          <tr>
            <th>{{ i18n.t('plan.freight.mode.label') }}</th>
            <th class="num">{{ i18n.t('plan.freight.col.trips') }}</th>
            <th class="num">{{ i18n.t('plan.freight.col.cost') }}</th>
            <th class="num">{{ i18n.t('plan.freight.col.perM3') }}</th>
            <th class="num">{{ i18n.t('plan.freight.col.time') }}</th>
            <th class="num">{{ i18n.t('plan.freight.col.loss') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr :class="{ 'is-current': settings.mode === 'none' }" @click="pick('none')">
            <td colspan="6">
              <label
                ><input type="radio" :name="leg.key" :checked="settings.mode === 'none'" @change="pick('none')" />{{ i18n.t('plan.freight.mode.none') }}</label
              >
            </td>
          </tr>
          <tr v-for="row in rows" :key="row.mode" :class="{ 'is-current': settings.mode === row.mode }" @click="pick(row.mode)">
            <td>
              <label
                ><input type="radio" :name="leg.key" :checked="settings.mode === row.mode" @change="pick(row.mode)" />{{
                  i18n.t(`plan.freight.mode.${row.mode}`)
                }}</label
              >
            </td>
            <td class="num">{{ Number.isFinite(row.estimate.trips) ? whole(row.estimate.trips) : '—' }}</td>
            <td class="num" :title="row.why"><PriceText v-if="Number.isFinite(row.cost)" inline compact currency="" :value="row.cost" /><template v-else>—</template></td>
            <td class="num"><PriceText v-if="Number.isFinite(row.perM3)" inline compact currency="" :value="row.perM3" /><template v-else>—</template></td>
            <td class="num" :title="row.why">{{ row.mode === 'courier' && !settings.courier.days ? '—' : time(row.estimate.seconds) }}</td>
            <td class="num"><PriceText v-if="Number.isFinite(row.loss)" inline compact currency="" :value="row.loss" /><template v-else>—</template></td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="leg.kind === 'move' && current" class="bp-note">{{ i18n.t('plan.freight.moveNote') }}</p>
    <p v-if="current?.why" class="bp-note bp-warn">{{ current.why }}</p>

    <template v-if="settings.mode === 'self' || jumping">
      <div class="bp-row">
        <label class="bp-field plan-leg-ship">
          <span>{{ i18n.t('plan.freight.ship') }}</span>
          <n-select :value="shipID" size="small" :options="shipOptions" @update:value="setShip" />
        </label>
        <label class="bp-field">
          <span>{{ i18n.t('plan.freight.capacity') }}</span>
          <n-input-number
            :value="settings.capacity ?? null"
            :min="1"
            size="small"
            :show-button="false"
            :placeholder="current?.estimate.capacity ? whole(current.estimate.capacity) : ''"
            @update:value="(v: number | null) => patch({ capacity: v ?? undefined })"
          />
        </label>
        <label class="bp-field">
          <span>{{ i18n.t('plan.freight.hours') }}</span>
          <n-input-number
            :value="settings.hours ?? null"
            :min="0"
            size="small"
            :show-button="false"
            :placeholder="i18n.t('plan.freight.auto')"
            @update:value="(v: number | null) => patch({ hours: v ?? undefined })"
          />
        </label>
      </div>
      <p class="plan-leg-load">
        <span v-if="jumping && path"
          >{{ i18n.t('plan.freight.jumpRoute', { jumps: path.lightYears.length, ly: path.lightYears.reduce((sum, ly) => sum + ly, 0).toFixed(2) }) }}<template v-if="path.gates">{{ i18n.t('plan.freight.landing', { system: system(path.landing!), jumps: path.gates }) }}</template></span
        >
        <span v-else-if="!jumping && context.gateWarps">{{
          i18n.t('plan.freight.gateRoute', { jumps: context.gateWarps.length - 1, mode: i18n.t(`plan.freight.route.${settings.routeMode}`) })
        }}</span>
        <span v-if="jumping && context.jumpShip?.jump && Number.isFinite(current?.estimate.fuel)">
          {{ i18n.t('plan.freight.fuel') }} {{ nameOf(context.jumpShip.jump.fuelTypeID) }} × {{ whole(current!.estimate.fuel!) }}
        </span>
        <router-link :to="mapLink">{{ i18n.t('plan.freight.openMap') }}</router-link>
      </p>
    </template>

    <div v-else-if="settings.mode === 'courier'" class="bp-row plan-leg-terms">
      <label class="bp-field">
        <span>{{ i18n.t('plan.freight.quote') }}</span>
        <n-input-number
          :value="settings.courier.quote ?? null"
          :min="0"
          size="small"
          :show-button="false"
          @update:value="(v: number | null) => terms({ quote: v ?? undefined })"
        />
      </label>
      <template v-if="settings.courier.quote === undefined">
        <label class="bp-field">
          <span>{{ i18n.t('plan.freight.rate') }}</span>
          <n-input-number
            :value="settings.courier.perM3"
            :min="0"
            size="small"
            :show-button="false"
            @update:value="(v: number | null) => terms({ perM3: v ?? 0 })"
          />
        </label>
        <label class="bp-field">
          <span>{{ i18n.t('plan.freight.percent') }}</span>
          <n-input-number
            :value="settings.courier.collateralPercent"
            :min="0"
            :max="100"
            size="small"
            :show-button="false"
            @update:value="(v: number | null) => terms({ collateralPercent: v ?? 0 })"
          />
        </label>
      </template>
      <label class="bp-field">
        <span>{{ i18n.t('plan.freight.collateral') }}</span>
        <n-input-number
          :value="settings.courier.collateral ?? null"
          :min="0"
          size="small"
          :show-button="false"
          :placeholder="Number.isFinite(leg.load.value) ? whole(leg.load.value) : ''"
          @update:value="(v: number | null) => terms({ collateral: v ?? undefined })"
        />
      </label>
      <label class="bp-field">
        <span>{{ i18n.t('plan.freight.days') }}</span>
        <n-input-number
          :value="settings.courier.days"
          :min="0"
          size="small"
          :show-button="false"
          @update:value="(v: number | null) => terms({ days: v ?? 0 })"
        />
      </label>
      <label class="bp-field">
        <span>{{ i18n.t('plan.freight.maxVolume') }}</span>
        <n-input-number
          :value="settings.courier.maxVolume ?? null"
          :min="1"
          size="small"
          :show-button="false"
          @update:value="(v: number | null) => terms({ maxVolume: v ?? undefined })"
        />
      </label>
    </div>

    <div v-if="loss && current" class="plan-leg-loss">
      <strong>{{ i18n.t('plan.freight.loss.title') }}</strong>
      <p>
        {{ i18n.t(settings.mode === 'courier' ? 'plan.freight.loss.courier' : 'plan.freight.loss.self') }}
        <template v-if="Number.isFinite(loss.net)">{{ i18n.t('plan.freight.loss.net') }} <b><PriceText inline compact :value="loss.net" /></b></template>
      </p>
      <p v-if="settings.mode === 'courier' && loss.short > 0" class="bp-warn">
        {{ i18n.t('plan.freight.loss.short') }} <PriceText inline compact :value="loss.short" />
        <n-button size="tiny" @click="terms({ collateral: undefined })">{{ i18n.t('plan.freight.loss.match') }}</n-button>
      </p>
      <p v-if="loss.invested !== undefined && Number.isFinite(loss.invested)">
        {{ i18n.t('plan.freight.loss.invested') }} <PriceText inline compact :value="loss.invested" />
      </p>
      <p>{{ i18n.t(leg.kind === 'in' ? 'plan.freight.loss.rebuy' : 'plan.freight.loss.remake', { time: formatJobDuration(loss.redoSeconds) }) }}</p>
      <p v-if="stopped.count">{{ i18n.t('plan.freight.loss.stops', { n: stopped.count, names: stopped.names }) }}</p>
      <p v-if="settings.mode === 'courier'" class="bp-note">{{ i18n.t('plan.freight.loss.refund') }}</p>
    </div>

    <div v-if="settings.mode !== 'none' || templates.length" class="bp-row plan-leg-template">
      <n-select
        v-if="templates.length"
        :value="chosen"
        size="small"
        clearable
        :options="templates.map((entry) => ({ value: entry.name, label: entry.name }))"
        :placeholder="i18n.t('plan.freight.template.use')"
        :aria-label="i18n.t('plan.freight.template.use')"
        @update:value="applyTemplate"
      />
      <n-button v-if="chosen" size="small" quaternary @click="forget">{{ i18n.t('plan.freight.template.remove') }}</n-button>
      <template v-if="settings.mode !== 'none'">
        <n-input
          v-model:value="naming"
          size="small"
          :placeholder="i18n.t('plan.freight.template.name')"
          :aria-label="i18n.t('plan.freight.template.name')"
          @keyup.enter="keepTemplate"
        />
        <n-button size="small" :disabled="!naming.trim()" @click="keepTemplate">{{ i18n.t('plan.freight.template.save') }}</n-button>
      </template>
    </div>

    <details class="plan-leg-cargo">
      <summary>{{ i18n.t('plan.freight.cargo') }}</summary>
      <div class="bp-row">
        <n-button size="small" @click="copy">{{ i18n.t('plan.shopping.copy') }}</n-button>
        <span v-if="copied" class="bp-note">{{ i18n.t('plan.shopping.copied') }}</span>
      </div>
      <div class="bp-table-wrap">
        <table class="bp-table">
          <thead>
            <tr>
              <th>{{ i18n.t('plan.shopping.item') }}</th>
              <th class="num">{{ i18n.t('plan.shopping.quantity') }}</th>
              <th class="num">m³</th>
              <th class="num">{{ i18n.t('plan.freight.value') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in cargo" :key="item.typeID">
              <td><TypeLabel :type-id="item.typeID" :name="nameOf(item.typeID)" :icon="false" /></td>
              <td class="num">{{ whole(item.quantity) }}</td>
              <td class="num">{{ Number.isFinite(item.volume) ? whole(item.volume) : '—' }}</td>
              <td class="num"><PriceText v-if="Number.isFinite(item.value)" inline compact :value="item.value" /><template v-else>—</template></td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </section>
</template>

<style scoped>
.plan-leg.is-active {
  border-color: var(--accent);
}
.plan-leg-kind {
  color: var(--muted);
  font-size: var(--t-sm);
  font-weight: 400;
}
.plan-leg-load {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1) var(--s5, 20px);
  margin: 0;
  color: var(--text-soft);
  font-size: var(--t-sm);
}
.plan-leg-load b {
  color: var(--text);
}
.plan-leg-load a {
  color: var(--accent);
}
.plan-leg-modes tbody tr {
  cursor: pointer;
}
.plan-leg-modes tr.is-current {
  background: var(--accent-soft);
  box-shadow: inset 2px 0 0 var(--accent);
}
.plan-leg-modes input {
  margin: 0 var(--s2) 0 0;
}
@media (max-width: 600px) {
  .plan-leg-modes {
    min-width: 0;
    font-size: var(--t-xs);
  }
  .plan-leg-modes th,
  .plan-leg-modes td {
    padding: var(--s2) 3px;
  }
  .plan-leg-modes th {
    white-space: normal;
  }
  .plan-leg-modes input {
    margin-right: 4px;
  }
}
.plan-leg-ship {
  width: 200px;
}
.plan-leg .bp-field :deep(.n-input-number) {
  width: 150px;
}
.plan-leg-loss {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  padding: var(--s2) var(--s3);
  border-left: 2px solid var(--line-strong);
  font-size: var(--t-sm);
}
.plan-leg-loss p {
  margin: 0;
}
.plan-leg-loss p :deep(.n-button) {
  margin-left: var(--s2);
}
.plan-leg-template {
  align-items: center;
}
.plan-leg-template > * {
  max-width: 220px;
}
.plan-leg-cargo summary {
  color: var(--accent);
  font-size: var(--t-sm);
  cursor: pointer;
}
.plan-leg-cargo[open] {
  display: grid;
  gap: var(--s2);
}
</style>
