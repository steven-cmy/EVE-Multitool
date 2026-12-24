<script setup lang="ts">
/** 按地点的物料清单：每个地点一组，写明要备齐什么、已有多少、还缺多少、缺的从哪里来 */
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { bomText, boughtHere, outstanding, shortOf, type BomLine, type BomSite, type BomSource } from '@/modules/industry/domain/plan/bom';
import { newSelfSource } from '@/modules/industry/domain/plan/supply';
import { copyText } from '@/modules/industry/store/copyText';
import type { usePlan } from '@/modules/industry/store/usePlan';
import PriceCell from '@/modules/industry/ui/price/PriceCell.vue';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useSystemNames } from './useSystemNames';

const props = defineProps<{ data: ReturnType<typeof usePlan>; nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const { store, run } = props.data;

const sites = computed(() => props.data.bom.value);
const systemName = useSystemNames(() => (sites.value ?? []).flatMap((site) => [site.place, ...site.lines.flatMap((line) => [...line.to.map((entry) => entry.place), ...line.sources.map((source) => source.from ?? 0)])]).filter((id) => id > 0));
const placeName = (place: number) => (place > 0 ? systemName(place) : i18n.t('plan.bom.anywhere'));
const rolesOf = (site: BomSite) => site.roles.map((role) => i18n.t(`plan.bom.role.${role}`)).join(' · ');

const whole = (value: number) => Math.max(0, Math.ceil(value - 1e-6)).toLocaleString(i18n.locale.value);
const onlyShort = ref(false);
const rows = (site: BomSite) => {
  const cost = (line: BomLine) => boughtHere(line)?.cost ?? 0;
  return site.lines
    .filter((line) => !onlyShort.value || shortOf(line) > 0)
    .sort((a, b) => b.missing - a.missing || (cost(b) || 0) - (cost(a) || 0) || a.typeID - b.typeID);
};
const sourceText = (source: BomSource) => {
  const what = source.kind === 'haul' ? i18n.t('plan.bom.from.haul', { place: placeName(source.from ?? 0) }) : i18n.t(`plan.bom.from.${source.kind}`);
  return `${what} ${whole(source.quantity)}`;
};
const totalOf = (site: BomSite) => site.lines.reduce((sum, line) => sum + (boughtHere(line)?.cost ?? 0), 0);
const buysAt = (site: BomSite) => site.lines.some(boughtHere);

/** 蓝图拷贝和发明材料要注明 */
const listed = computed(() => new Map(props.data.shopping.value.map((line) => [line.typeID, line])));
const noteOf = (typeID: number) => {
  const line = listed.value.get(typeID);
  return line?.bpc ? i18n.t(line.original ? 'plan.shopping.original' : 'plan.shopping.bpc') : line?.ore ? i18n.t('plan.refine.forRefining') : line?.expected ? i18n.t('plan.shopping.expected') : '';
};
const canSelf = (line: BomLine) => {
  const node = props.data.plan.value?.nodes.get(line.typeID);
  const entry = listed.value.get(line.typeID);
  return !run.value && !!boughtHere(line) && !!node && node.method === 'buy' && !node.self && !entry?.ore && !entry?.bpc;
};

const copied = ref<number>();
const copy = async (site: BomSite) => {
  copied.value = (await copyText(bomText(outstanding(site), props.nameOf))) ? site.place : undefined;
  setTimeout(() => (copied.value = undefined), 2000);
};
</script>

<template>
  <div class="plan-bom">
    <n-skeleton v-if="data.pricesLoading.value && !sites" text :repeat="4" />
    <p v-else-if="!sites?.length" class="bp-note">{{ i18n.t('plan.bom.empty') }}</p>
    <template v-else>
      <div class="bp-row plan-bom-bar">
        <span class="bp-note">{{ i18n.t('plan.bom.note') }}</span>
        <n-checkbox v-model:checked="onlyShort" size="small">{{ i18n.t('plan.bom.onlyShort') }}</n-checkbox>
      </div>
      <section v-for="site in sites" :key="site.place" class="bp-card plan-bom-site">
        <header>
          <h3>{{ placeName(site.place) }}</h3>
          <span class="bp-note">{{ rolesOf(site) }}</span>
          <span class="plan-bom-space" />
          <span v-if="buysAt(site)">{{ i18n.t('plan.bom.spend') }} <b><PriceText v-if="Number.isFinite(totalOf(site))" inline compact :value="totalOf(site)" /><template v-else>—</template></b></span>
          <n-button size="small" :disabled="!outstanding(site).length" :title="i18n.t('plan.bom.copyTip')" @click="copy(site)">{{ i18n.t(copied === site.place ? 'plan.shopping.copied' : 'plan.bom.copy') }}</n-button>
        </header>
        <p v-if="!rows(site).length" class="bp-note">{{ i18n.t('plan.bom.complete') }}</p>
        <div v-else class="bom-table" role="table">
          <div class="bom-row bom-head" role="row">
            <span role="columnheader">{{ i18n.t('plan.shopping.item') }}</span>
            <span role="columnheader" class="num">{{ i18n.t('plan.bom.need') }}</span>
            <span role="columnheader" class="num">{{ i18n.t('plan.bom.have') }}</span>
            <span role="columnheader" class="num">{{ i18n.t('plan.bom.short') }}</span>
            <span role="columnheader">{{ i18n.t('plan.bom.source') }}</span>
            <span role="columnheader" class="num">{{ i18n.t('plan.shopping.unit') }}</span>
            <span role="columnheader" class="num">{{ i18n.t('plan.shopping.cost') }}</span>
          </div>
          <div v-for="line in rows(site)" :key="line.typeID" class="bom-row" :class="{ 'is-missing': line.missing > 0 }" role="row">
            <span role="cell" class="bom-name">
              <TypeLabel :type-id="line.typeID" :name="nameOf(line.typeID)" />
              <small v-if="noteOf(line.typeID)" class="bp-note">{{ noteOf(line.typeID) }}</small>
            </span>
            <span role="cell" class="num bom-need"><small>{{ i18n.t('plan.bom.need') }}</small>{{ whole(line.need) }}</span>
            <span role="cell" class="num bom-have"><small>{{ i18n.t('plan.bom.have') }}</small>{{ whole(line.have) }}</span>
            <span role="cell" class="num bom-short" :class="{ 'is-done': shortOf(line) === 0 }"><small>{{ i18n.t('plan.bom.short') }}</small>{{ shortOf(line) > 0 ? whole(shortOf(line)) : '✓' }}</span>
            <span role="cell" class="bom-source">
              <span v-for="source in line.sources" :key="`${source.kind}-${source.from}`">{{ sourceText(source) }}</span>
              <span v-if="line.missing > 0" class="bom-missing">⚠ {{ i18n.t('plan.bom.missing', { n: whole(line.missing) }) }}</span>
              <span v-for="entry in line.to" :key="`to-${entry.place}`" class="bom-to">→ {{ i18n.t('plan.bom.to', { place: placeName(entry.place), n: whole(entry.quantity) }) }}</span>
              <n-button v-if="canSelf(line)" size="tiny" quaternary @click="store.setSelfSource(line.typeID, newSelfSource())">{{ i18n.t('plan.shopping.markSelf') }}</n-button>
            </span>
            <span role="cell" class="num bom-unit">
              <template v-if="boughtHere(line)">
                <PriceText v-if="listed.get(line.typeID)?.bpc" inline :value="listed.get(line.typeID)!.unitPrice" />
                <PriceCell v-else :type-id="line.typeID" :name="nameOf(line.typeID)" :item="data.industryPrices.items.materials.value.get(line.typeID)" :loading="data.pricesLoading.value" />
              </template>
            </span>
            <span role="cell" class="num bom-cost">
              <template v-if="boughtHere(line)"><PriceText v-if="Number.isFinite(boughtHere(line)!.cost)" inline compact :value="boughtHere(line)!.cost" /><template v-else>—</template></template>
            </span>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.plan-bom {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.plan-bom-bar {
  justify-content: space-between;
}
.plan-bom-site header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s1) var(--s3);
}
.plan-bom-site h3 {
  margin: 0;
}
.plan-bom-space {
  flex: 1;
}
.bom-row {
  display: grid;
  grid-template-columns: minmax(150px, 1.3fr) 90px 90px 90px minmax(180px, 1.5fr) minmax(130px, auto) 110px;
  gap: var(--s1) var(--s3);
  align-items: center;
  padding: var(--s1) var(--s2);
  border-bottom: 1px solid var(--line);
  font-size: var(--t-sm);
}
.bom-head {
  border-bottom-color: var(--line-strong);
  color: var(--muted);
  font-size: var(--t-xs);
}
.bom-row .num {
  text-align: right;
}
.bom-row small {
  display: none;
}
.bom-name {
  min-width: 0;
}
.bom-name small {
  display: inline;
  margin-left: var(--s1);
}
.bom-short {
  font-weight: 600;
}
.bom-short.is-done {
  color: var(--ok);
}
.bom-source {
  padding-left: var(--s3);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 var(--s3);
}
.bom-to {
  color: var(--muted);
}
.bom-missing {
  color: var(--danger);
}
.bom-row.is-missing {
  background: var(--danger-soft);
}
@media (max-width: 1000px) {
  .bom-head {
    display: none;
  }
  .bom-row {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    grid-template-areas:
      'name name name'
      'need have short'
      'source source source'
      'unit unit cost';
    padding: var(--s2) 0;
  }
  .bom-row .num {
    text-align: left;
  }
  .bom-row .num small {
    display: block;
    color: var(--muted);
    font-weight: 400;
  }
  .bom-name {
    grid-area: name;
  }
  .bom-need {
    grid-area: need;
  }
  .bom-have {
    grid-area: have;
  }
  .bom-short {
    grid-area: short;
  }
  .bom-source {
    grid-area: source;
    padding-left: 0;
  }
  .bom-unit {
    grid-area: unit;
  }
  .bom-row .bom-cost {
    grid-area: cost;
    text-align: right;
  }
  .bom-unit:empty,
  .bom-cost:empty {
    display: none;
  }
}
</style>
