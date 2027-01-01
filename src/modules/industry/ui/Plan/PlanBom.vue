<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
/** 按地点的物料清单：每个地点一组，写明要备齐什么、已有多少、还缺多少、缺的从哪里来 */
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { BOM_ACTIVITIES, bomText, boughtAt, boughtHere, buyDates, madeHere, everything, outsideOf, outstanding, purchases, splitLine, type BomLine, type BomSite, type BomSource } from '@/modules/industry/domain/plan/bom';
import { newSelfSource } from '@/modules/industry/domain/plan/supply';
import { copyText } from '@/modules/industry/store/copyText';
import type { usePlan } from '@/modules/industry/store/usePlan';
import PriceCell from '@/modules/industry/ui/price/PriceCell.vue';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import PlanBuyEvery from './PlanBuyEvery.vue';
import { useStepText } from './useStepText';
import { useSystemNames } from './useSystemNames';
import { keepOnBack } from '@/shared/back/pageMemory';

const props = defineProps<{ data: ReturnType<typeof usePlan>; nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const { store, run } = props.data;
const { clock } = useStepText(props.data, props.nameOf);

const sites = computed(() => props.data.bom.value);
const systemName = useSystemNames(() => (sites.value ?? []).flatMap((site) => [site.place, ...site.lines.flatMap((line) => [...line.to.map((entry) => entry.place), ...line.sources.map((source) => source.from ?? 0)])]).filter((id) => id > 0));
const placeName = (place: number) => (place > 0 ? systemName(place) : i18n.t('plan.bom.anywhere'));
const rolesOf = (site: BomSite) => site.roles.map((role) => i18n.t(`plan.bom.role.${role}`)).join(' · ');

const whole = (value: number) => Math.max(0, Math.ceil(value - 1e-6)).toLocaleString(i18n.locale.value);
const onlyShort = ref(false);
keepOnBack('plan.onlyShort', onlyShort);
/** 分几次买时，只看哪一次的：地点 → 第几次 */
const picked = ref<Record<number, number>>({});
const batchOf = (site: BomSite): number | undefined => buyDates(site)[picked.value[site.place] ?? -1]?.at;
const batchOptions = (site: BomSite) => [
  { value: -1, label: i18n.t('plan.stage.all') },
  ...buyDates(site).map(({ at }, index) => ({ value: index, label: i18n.t('plan.stage.batch', { n: index + 1, at: clock(at) }) })),
];
const rowsOf = (site: BomSite, lines: readonly BomLine[]) => {
  const cost = (line: BomLine) => boughtHere(line)?.cost ?? 0;
  return lines
    .filter((line) => !madeHere(line) && (!onlyShort.value || outsideOf(line) > 0))
    .filter((line) => batchOf(site) === undefined || boughtHere(line)?.batches.some((batch) => batch.at === batchOf(site)))
    .sort((a, b) => b.missing - a.missing || (cost(b) || 0) - (cost(a) || 0) || a.typeID - b.typeID);
};
/** 按活动分组只改怎么列，数量和复制的内容不变；偏好存在本机 */
const GROUP_KEY = 'plan-bom-group-v1';
const readGrouped = () => {
  try {
    return localStorage.getItem(GROUP_KEY) === '1';
  } catch {
    return false;
  }
};
const grouped = ref(readGrouped());
const setGrouped = (on: boolean) => {
  grouped.value = on;
  try {
    localStorage.setItem(GROUP_KEY, on ? '1' : '0');
  } catch {
    // 忽略存储错误
  }
};
const cards = computed(() =>
  (sites.value ?? []).map((site) => {
    if (!grouped.value) return { site, groups: [{ key: 'all' as const, lines: rowsOf(site, site.lines) }].filter((group) => group.lines.length) };
    const parts = site.lines.flatMap(splitLine);
    return {
      site,
      groups: BOM_ACTIVITIES.map((key) => ({
        key,
        lines: rowsOf(
          site,
          parts.filter((part) => part.activity === key).map((part) => part.line),
        ),
      })).filter((group) => group.lines.length),
    };
  }),
);
/** 就在这里做出来的，分开列，免得当成还要准备 */
const made = (site: BomSite) => (batchOf(site) === undefined ? site.lines.filter(madeHere) : []);
const costAt = (site: BomSite, line: BomLine) => boughtHere(line)?.batches.find((batch) => batch.at === batchOf(site))?.cost ?? boughtHere(line)!.cost;
const sourceText = (site: BomSite, source: BomSource) => {
  const what = source.kind === 'haul' ? i18n.t('plan.bom.from.haul', { place: placeName(source.from ?? 0) }) : i18n.t(`plan.bom.from.${source.kind}`);
  // 当地造的本来就写着，别处运来的要说明是自己造的
  const own = (source.kind === 'haul' || source.kind === 'coming') && whole(source.made) !== '0' ? ` ${source.quantity - source.made < 0.5 ? i18n.t('plan.bom.own') : i18n.t('plan.bom.ownPart', { n: whole(source.made) })}` : '';
  const text = `${what} ${whole(source.quantity)}${own}`;
  return source.batches.length && buyDates(site).length > 1 ? i18n.t('plan.stage.times', { text, list: source.batches.map((batch) => `${clock(batch.at)} × ${whole(batch.quantity)}`).join(i18n.t('plan.stage.comma')) }) : text;
};
const totalOf = (site: BomSite) =>
  buyDates(site).find((entry) => entry.at === batchOf(site))?.cost ?? site.lines.reduce((sum, line) => sum + (boughtHere(line)?.cost ?? 0), 0);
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

const copied = ref<string>();
const toCopy = (site: BomSite) => {
  const at = batchOf(site);
  return at !== undefined ? boughtAt(site, at) : buysAt(site) ? purchases(site) : outstanding(site);
};
const copy = async (site: BomSite, all = false) => {
  copied.value = (await copyText(bomText(all ? everything(site) : toCopy(site), props.nameOf))) ? `${site.place}${all ? '-all' : ''}` : undefined;
  setTimeout(() => (copied.value = undefined), 2000);
};
</script>

<template>
  <div class="plan-bom">
    <n-skeleton v-if="data.pricesLoading.value && !sites" text :repeat="4" />
    <p v-else-if="!sites?.length" class="bp-note">{{ i18n.t('plan.bom.empty') }}</p>
    <template v-else>
      <div class="bp-row plan-bom-bar">
        <span class="bp-note">{{ $t('help.about') }}<HelpHint :label="$t('help.about')">{{ i18n.t('plan.bom.note') }}</HelpHint></span>
        <PlanBuyEvery v-if="!run" :model-value="store.state.buyEvery" @update:model-value="(days) => store.setBuyEvery(days)" />
        <n-checkbox :checked="grouped" size="small" @update:checked="setGrouped">{{ i18n.t('plan.bom.group') }}</n-checkbox>
        <n-checkbox v-model:checked="onlyShort" size="small">{{ i18n.t('plan.bom.onlyShort') }}</n-checkbox>
      </div>
      <section v-for="{ site, groups } in cards" :key="site.place" class="bp-card plan-bom-site">
        <header>
          <h3>{{ placeName(site.place) }}</h3>
          <span class="bp-note">{{ rolesOf(site) }}</span>
          <span class="plan-bom-space" />
          <n-select
            v-if="buyDates(site).length > 1"
            size="small"
            style="width: 200px"
            :value="picked[site.place] ?? -1"
            :options="batchOptions(site)"
            :aria-label="i18n.t('plan.stage.label')"
            @update:value="(value: number) => (picked = { ...picked, [site.place]: value })"
          />
          <span v-if="buysAt(site)">{{ i18n.t('plan.bom.spend') }} <b><PriceText v-if="Number.isFinite(totalOf(site))" inline compact :value="totalOf(site)" /><template v-else>—</template></b></span>
          <n-button size="small" :disabled="!toCopy(site).length" :title="i18n.t(buysAt(site) ? 'plan.bom.buyTip' : 'plan.bom.copyTip')" @click="copy(site)">{{ i18n.t(copied === `${site.place}` ? 'plan.shopping.copied' : batchOf(site) !== undefined ? 'plan.stage.copy' : buysAt(site) ? 'plan.bom.copyBuy' : 'plan.bom.copy') }}</n-button>
          <n-button size="small" :disabled="!everything(site).length" :title="i18n.t('plan.bom.copyAllTip')" @click="copy(site, true)">{{ i18n.t(copied === `${site.place}-all` ? 'plan.shopping.copied' : 'plan.bom.copyAll') }}</n-button>
        </header>
        <p v-if="!groups.length" class="bp-note">{{ i18n.t('plan.bom.complete') }}</p>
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
          <template v-for="group in groups" :key="group.key">
          <div v-if="group.key !== 'all'" class="bom-group" role="row">
            <span role="cell">{{ i18n.t(`plan.bom.activity.${group.key}`) }}</span>
            <small class="bp-note">{{ i18n.t('plan.bom.kinds', { n: group.lines.length }) }}</small>
          </div>
          <div v-for="line in group.lines" :key="line.typeID" class="bom-row" :class="{ 'is-missing': line.missing > 0 }" role="row">
            <span role="cell" class="bom-name">
              <TypeLabel :type-id="line.typeID" :name="nameOf(line.typeID)" />
              <small v-if="noteOf(line.typeID)" class="bp-note">{{ noteOf(line.typeID) }}</small>
            </span>
            <span role="cell" class="num bom-need"><small>{{ i18n.t('plan.bom.need') }}</small>{{ whole(line.need) }}</span>
            <span role="cell" class="num bom-have"><small>{{ i18n.t('plan.bom.have') }}</small>{{ whole(line.have) }}</span>
            <span role="cell" class="num bom-short" :class="{ 'is-done': outsideOf(line) === 0 }"><small>{{ i18n.t('plan.bom.short') }}</small>{{ outsideOf(line) > 0 ? whole(outsideOf(line)) : '✓' }}</span>
            <span role="cell" class="bom-source">
              <span v-for="source in line.sources" :key="`${source.kind}-${source.from}`">{{ sourceText(site, source) }}</span>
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
              <template v-if="boughtHere(line)"><PriceText v-if="Number.isFinite(costAt(site, line))" inline compact :value="costAt(site, line)" /><template v-else>—</template></template>
            </span>
          </div>
          </template>
        </div>
        <details v-if="made(site).length" class="plan-bom-made">
          <summary>{{ i18n.t('plan.bom.made', { n: made(site).length }) }}</summary>
          <ul>
            <li v-for="line in made(site)" :key="line.typeID">
              <TypeLabel :type-id="line.typeID" :name="nameOf(line.typeID)" />
              <span class="bp-note">{{ [line.have > 0 ? `${i18n.t('plan.bom.have')} ${whole(line.have)}` : '', ...line.sources.map((source) => sourceText(site, source))].filter(Boolean).join(' · ') }}</span>
            </li>
          </ul>
        </details>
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
.bom-group {
  display: flex;
  align-items: baseline;
  gap: var(--s2);
  padding: var(--s3) var(--s2) var(--s1);
  border-bottom: 1px solid var(--line-strong);
  font-weight: 600;
}
.bom-group small {
  font-weight: 400;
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

.plan-bom-made {
  margin-top: var(--s2);
}
.plan-bom-made summary {
  cursor: pointer;
  color: var(--muted);
  font-size: var(--t-sm);
}
.plan-bom-made ul {
  margin: var(--s2) 0 0;
  padding: 0;
  list-style: none;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(320px, 100%), 1fr));
  gap: var(--s1) var(--s3);
}
.plan-bom-made li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2);
  min-width: 0;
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
